import openapi from '../../openapi.json';

/**
 * 외부 에이전트에 앱 API를 그대로 도구로 준다 (명세 F-11, 2026-12-22 결정: 사람이 할 수 있는 작업은 바로 실행).
 * 도구 목록은 커밋된 openapi.json에서 만든다. openapi.spec.ts가 이 파일이 컨트롤러·Zod 계약과 같은지 검사하므로
 * API가 바뀌면 도구도 같이 바뀐다. 실행은 McpService가 연결한 사용자 권한으로 같은 API를 다시 부른다.
 */

/** 도구로 주지 않는 API. 계정·연결을 넘겨주거나(로그인·세션 연장·비밀번호·에이전트 연결), MCP로 주고받을 수 없는 것(파일 원본·SSE)이다. */
const EXCLUDED = new Set([
  'healthHealth', 'register', 'login', 'clientLogin', 'createClientApplication', 'authChangePassword', 'refreshSession',
  'getOauthRequest', 'decideOauthRequest', 'mcpConnectionsList', 'mcpConnectionsRemove', 'registerBridgeDevice',
  'aiChat', 'uploadEventFile', 'startFileUpload', 'uploadFilePart', 'completeFileUpload', 'abortFileUpload', 'downloadFile', 'importExcelUpload',
]);
/** Client 포털 전용 API. 내부 직원에게는 의미가 없다. */
const EXCLUDED_PREFIX = ['/portal/'];

type Schema = Record<string, unknown>;
type Operation = {
  operationId?: string;
  summary?: string;
  parameters?: { name: string; in: string; required?: boolean; schema?: Schema; description?: string }[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { content?: Record<string, unknown> }>;
};

export type AppOperation = { method: string; path: string; pathParams: string[]; queryParams: string[]; hasBody: boolean };
export type McpToolDef = { name: string; description: string; inputSchema: Schema; annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean } };

const components = (openapi as { components?: { schemas?: Record<string, Schema> } }).components?.schemas ?? {};

/**
 * OpenAPI 3.0의 경계 표기(`minimum: 0, exclusiveMinimum: true`)를 MCP가 쓰는 JSON Schema 표기(`exclusiveMinimum: 0`)로 바꾼다.
 * 불리언을 그대로 주면 Claude 등이 스키마가 틀렸다며 그 도구를 통째로 뺀다.
 */
const toJsonSchemaBounds = (schema: Schema): Schema => {
  const result = { ...schema };
  for (const [bound, exclusive] of [['minimum', 'exclusiveMinimum'], ['maximum', 'exclusiveMaximum']] as const) {
    if (typeof result[exclusive] !== 'boolean') continue;
    if (result[exclusive] && typeof result[bound] === 'number') {
      result[exclusive] = result[bound];
      delete result[bound];
    } else delete result[exclusive];
  }
  return result;
};

/** 에이전트가 따로 찾아보지 않아도 되게 $ref를 펼친다. 순환 참조는 빈 객체로 끊는다. */
const inline = (value: unknown, seen: string[] = []): unknown => {
  if (Array.isArray(value)) return value.map((v) => inline(v, seen));
  if (!value || typeof value !== 'object') return value;
  const ref = (value as { $ref?: unknown }).$ref;
  if (typeof ref === 'string') {
    const name = ref.replace('#/components/schemas/', '');
    return seen.includes(name) || !components[name] ? {} : inline(components[name], [...seen, name]);
  }
  return toJsonSchemaBounds(Object.fromEntries(Object.entries(value).map(([k, v]) => [k, inline(v, seen)])));
};

const isJson = (content: Record<string, unknown> | undefined) => !content || Object.keys(content).every((type) => type === 'application/json');

function build() {
  const tools: McpToolDef[] = [];
  const operations = new Map<string, AppOperation>();
  for (const [path, item] of Object.entries(openapi.paths as Record<string, Record<string, Operation>>)) {
    if (EXCLUDED_PREFIX.some((prefix) => path.startsWith(prefix))) continue;
    for (const [method, op] of Object.entries(item)) {
      const name = op.operationId;
      if (!name || EXCLUDED.has(name) || !isJson(op.requestBody?.content) || !Object.values(op.responses ?? {}).every((r) => isJson(r.content))) continue;
      const params = op.parameters ?? [];
      const pathParams = params.filter((p) => p.in === 'path');
      const queryParams = params.filter((p) => p.in === 'query');
      const body = op.requestBody?.content?.['application/json']?.schema;

      const properties: Schema = Object.fromEntries(pathParams.map((p) => [p.name, { type: 'string', format: 'uuid' }]));
      const required = pathParams.map((p) => p.name);
      if (queryParams.length) {
        properties.query = {
          type: 'object',
          properties: Object.fromEntries(queryParams.map((p) => [p.name, { ...(inline(p.schema) as Schema), ...(p.description ? { description: p.description } : {}) }])),
          required: queryParams.filter((p) => p.required).map((p) => p.name),
        };
        if (queryParams.some((p) => p.required)) required.push('query');
      }
      if (body) {
        properties.body = inline(body);
        if (op.requestBody?.required !== false) required.push('body');
      }

      const verb = method.toUpperCase();
      tools.push({
        name,
        description: `${op.summary ?? name} [${verb} ${path}]${verb === 'GET' ? '' : ' 사용자 권한으로 바로 반영된다.'}`,
        inputSchema: { type: 'object', properties, required, additionalProperties: false },
        annotations: verb === 'GET'
          ? { readOnlyHint: true, openWorldHint: false }
          : { readOnlyHint: false, destructiveHint: verb === 'DELETE', idempotentHint: verb === 'PUT' || verb === 'DELETE', openWorldHint: false },
      });
      operations.set(name, { method: verb, path, pathParams: required.filter((n) => n !== 'query' && n !== 'body'), queryParams: queryParams.map((p) => p.name), hasBody: Boolean(body) });
    }
  }
  return { tools, operations };
}

export const APP_TOOLS = build();

/** 도구 인자를 API 요청으로 바꾼다. 경로 값은 인코딩해 다른 경로로 새지 않게 한다. 틀리면 사유 문자열을 돌려준다. */
export function toRequest(op: AppOperation, args: Record<string, unknown>): { url: string; body?: unknown } | string {
  let url = op.path;
  for (const name of op.pathParams) {
    const value = args[name];
    if (typeof value !== 'string' || !value) return `${name}가 필요합니다.`;
    url = url.replace(`{${name}}`, encodeURIComponent(value));
  }
  const query = args.query;
  if (query !== undefined && (typeof query !== 'object' || query === null || Array.isArray(query))) return 'query는 객체여야 합니다.';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries((query ?? {}) as Record<string, unknown>)) {
    if (!op.queryParams.includes(key)) return `알 수 없는 query 값입니다: ${key}`;
    if (value === undefined || value === null) continue;
    for (const v of Array.isArray(value) ? value : [value]) search.append(key, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  if (search.size) url += `?${search}`;
  return op.hasBody ? { url, body: args.body ?? {} } : { url };
}
