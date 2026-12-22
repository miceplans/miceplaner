import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForbiddenException, Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { z } from 'zod';
import { AGENT_TOOLS, BRIDGE_TOOLS, bridgeDeviceStatusDto, isAgentToolName, isBridgeToolName, type AgentToolName, type BridgeToolName } from '@miceplans/contracts';
import { canQueryAi } from '@miceplans/domain';
import { ToolError, type PersonNameMasker } from '@miceplans/ai';
import { bridgeDeviceStatus, enqueueBridgeJob, hitRateLimit, listBridgeDevices, logAiCall, readBridgeJob, withContext, type Pool } from '@miceplans/db';
import { AiService } from '../ai/ai.service';
import { signAgentSession } from '../auth/jwt';
import type { AuthUser } from '../common/auth';
import { rateLimitKey } from '../common/rate-limit';
import { config } from '../config';
import { DB_POOL } from '../tokens';
import { APP_TOOLS, toRequest, type McpToolDef } from './app-tools';
import { handleMcpMessage, mcpTools, toolSuccess, toolText, type JsonRpcResponse, type McpToolResult } from './mcp-protocol';

/** 호출 로그(ai_calls.model)에서 MCP 호출을 웹 질의와 구분하는 값. 모델은 외부 에이전트 쪽에 있어 알 수 없다. */
export const MCP_LOG_MODEL = 'mcp';
const MCP_RATE_WINDOW_SECONDS = 60;
const LOG_ARGUMENT_CHARS = 4_000;
/** 앱 API 응답이 이보다 길면 자른다. 외부 모델의 문맥 한도와 함수 응답 크기를 넘지 않게 한다. */
const APP_RESULT_CHARS = 100_000;
/** 앱 API 한 번의 마감. 함수 최대 실행 시간(60초) 안에 MCP 응답을 끝낸다. */
const APP_CALL_TIMEOUT_MS = 45_000;
/** 데스크톱 브리지 도구. 직원 본인의 기기에만 명령을 맡긴다. */
const bridgeTools: McpToolDef[] = Object.entries(BRIDGE_TOOLS).map(([name, tool]) => ({
  name,
  description: tool.description,
  inputSchema: z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>,
  annotations: tool.readOnly ? { readOnlyHint: true, openWorldHint: false } : { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}));
const TOOLS = [...mcpTools, ...bridgeTools, ...APP_TOOLS.tools];

const parseBody = (text: string): unknown => {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * 외부 AI 에이전트(Meta Muse 등)에 MICEPLANNER 도구를 MCP로 제공한다 (명세 F-11).
 * 웹 AI와 같은 도구(이름 토큰화·예산 차단, 쓰기는 제안까지)와, 사용자가 할 수 있는 앱 API 전체(바로 반영)를 함께 준다.
 */
@Injectable()
export class McpService implements OnModuleDestroy {
  /** 앱 API 도구가 같은 Nest 앱을 실제 HTTP 요청으로 부르는 루프백 전용 서버. 처음 쓸 때 띄우고 인스턴스가 살아 있는 동안 재사용한다. */
  private loopback?: Promise<{ server: Server; origin: string }>;

  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(HttpAdapterHost) private readonly http: HttpAdapterHost,
  ) {}

  async onModuleDestroy() {
    if (this.loopback) (await this.loopback).server.close();
  }

  private origin() {
    this.loopback ??= new Promise((resolve, reject) => {
      const server = createServer(this.http.httpAdapter.getInstance());
      server.once('error', reject);
      // 외부에서 접속할 수 없게 127.0.0.1에만 열고, 프로세스 종료를 막지 않는다.
      server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
      server.unref();
    });
    return this.loopback.then((l) => l.origin);
  }

  async handle(user: AuthUser, message: unknown): Promise<JsonRpcResponse | null> {
    if (!canQueryAi(user.role)) throw new ForbiddenException('[403] Client는 AI 도구에 접근할 수 없습니다.');
    let masker: PersonNameMasker | undefined;
    return handleMcpMessage(message, {
      tools: TOOLS,
      call: async (name, args) => {
        const started = Date.now();
        // 사용자당 분당 도구 호출 한도. 카운터는 서버리스 인스턴스 사이에서 공유한다.
        const allowed = await withContext(this.pool, user, (db) => hitRateLimit(db, rateLimitKey('mcp', 'user', user.userId), MCP_RATE_WINDOW_SECONDS, config.mcpRequestsPerMinute));
        if (!allowed) return toolText('[429] 도구 호출이 너무 잦습니다. 잠시 후 다시 시도해 주세요.');
        if (isBridgeToolName(name)) return this.callBridge(user, name, args, started);
        if (!isAgentToolName(name)) return this.callApp(user, name, args, started);
        masker ??= await this.ai.createMasker(user);
        return this.callTool(user, masker, name, args, started);
      },
    });
  }

  private async callBridge(user: AuthUser, name: BridgeToolName, args: Record<string, unknown>, started: number): Promise<McpToolResult> {
    const input = BRIDGE_TOOLS[name].input.safeParse(args);
    if (!input.success) return toolText(`[400] 입력이 올바르지 않습니다: ${input.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);
    const result = await withContext(this.pool, user, async (db): Promise<McpToolResult> => {
      const iso = (d: Date | null) => d?.toISOString() ?? null;
      if (name === 'list_devices') {
        const devices = await listBridgeDevices(db);
        const statuses = await Promise.all(devices.map((d) => bridgeDeviceStatus(db, d.id)));
        return toolSuccess({ devices: statuses.flatMap((s) => (s ? [{ deviceId: s.id, name: s.name, online: s.online, lastSeen: iso(s.lastSeen), app: s.app }] : [])) });
      }
      const { deviceId } = input.data as { deviceId: string };
      const device = await bridgeDeviceStatus(db, deviceId);
      if (!device) return toolText('[404] 기기를 찾을 수 없습니다. list_devices로 내 기기 id를 확인하세요.');
      if (name === 'ping_device') {
        const job = await enqueueBridgeJob(db, user.userId, deviceId, (input.data as { commandId?: string }).commandId ?? randomUUID(), 'ping');
        if (!job) return toolText('[409] 다른 기기에서 이미 쓴 commandId입니다.');
        return toolSuccess({ ...job, note: device.online ? 'get_device_status로 결과를 확인하세요.' : '기기가 지금 연결돼 있지 않습니다. 5분 안에 앱이 켜지지 않으면 만료됩니다.' });
      }
      const jobId = (input.data as { jobId?: string }).jobId;
      const job = jobId ? await readBridgeJob(db, deviceId, jobId) : null;
      if (jobId && !job) return toolText('[404] 작업을 찾을 수 없습니다.');
      return toolSuccess(bridgeDeviceStatusDto.parse({ deviceId, name: device.name, online: device.online, lastSeen: iso(device.lastSeen), app: device.app ?? null, job }));
    });
    await this.log(user, name, args, !result.isError, started, result.isError ? result.content[0]!.text : null);
    return result;
  }

  /** 앱 API를 같은 사용자 권한으로 다시 부른다. 권한·RLS·버전 검사·감사 로그·알림은 사람이 화면에서 할 때와 같다. */
  private async callApp(user: AuthUser, name: string, args: Record<string, unknown>, started: number): Promise<McpToolResult> {
    const op = APP_TOOLS.operations.get(name)!;
    const request = toRequest(op, args);
    if (typeof request === 'string') return toolText(`[400] ${request}`);
    const token = await signAgentSession({ id: user.userId, role: user.role });
    const res = await fetch(`${await this.origin()}${request.url}`, {
      method: op.method,
      headers: { authorization: `Bearer ${token}`, ...(request.body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      signal: AbortSignal.timeout(APP_CALL_TIMEOUT_MS),
    });
    const ok = res.ok;
    const body = parseBody(await res.text());
    const message = (body as { message?: unknown } | null)?.message;
    const reason = typeof message === 'string' ? message : Array.isArray(message) ? message.join('; ') : '요청이 실패했습니다.';
    // 에이전트가 상태를 구분하도록 문구가 [코드]로 시작하지 않으면 붙인다.
    const error = ok ? null : /^\[\d{3}\]/.test(reason) ? reason : `[${res.status}] ${reason}`;
    await this.log(user, name, args, ok, started, error);
    if (!ok) return toolText(error!);
    if (body === null) return toolText(`완료했습니다 (${res.status}).`, false);
    const text = JSON.stringify(body);
    if (text.length > APP_RESULT_CHARS) return toolText(`${text.slice(0, APP_RESULT_CHARS)}… (응답이 길어 잘랐습니다. query로 범위를 좁혀 다시 조회하세요.)`, false);
    return toolSuccess(body);
  }

  private async callTool(user: AuthUser, masker: PersonNameMasker, name: AgentToolName, args: Record<string, unknown>, started: number): Promise<McpToolResult> {
    const input = AGENT_TOOLS[name].input.safeParse(args);
    if (!input.success) return toolText(`[400] 입력이 올바르지 않습니다: ${input.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`);

    const handlers = this.ai.toolHandlers(user, masker);
    const handler = handlers[name] as (value: unknown) => Promise<unknown>;
    let result: McpToolResult;
    let error: string | null = null;
    try {
      result = toolSuccess(await handler(input.data));
    } catch (e) {
      if (e instanceof ToolError) {
        error = e.message;
        result = toolText(masker.redactText(e.message));
      } else {
        error = e instanceof Error ? e.message : String(e);
        console.error(`[mcp] 도구 실행 실패 (${name}): ${error}`);
        result = toolText('[500] 도구를 실행하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
    }
    await this.log(user, name, args, !result.isError, started, error);
    return result;
  }

  /** 웹 질의와 같은 ai_calls에 남긴다(본인과 Super Admin만 조회). 인자는 외부 모델이 보낸 값이라 이미 이름이 토큰화돼 있다. */
  private async log(user: AuthUser, name: string, args: Record<string, unknown>, ok: boolean, started: number, error: string | null) {
    const serialized = JSON.stringify(args);
    const eventId = typeof args.eventId === 'string' && /^[0-9a-f-]{36}$/i.test(args.eventId) ? args.eventId : null;
    try {
      await withContext(this.pool, user, (db) =>
        logAiCall(db, {
          userId: user.userId, eventId, model: MCP_LOG_MODEL, messages: [],
          toolCalls: [{ name, arguments: serialized.length > LOG_ARGUMENT_CHARS ? `${serialized.slice(0, LOG_ARGUMENT_CHARS)}…` : serialized, ok }],
          promptTokens: null, completionTokens: null, latencyMs: Date.now() - started, error,
        }),
      );
    } catch {
      // 로그 실패가 도구 응답을 막지 않는다.
    }
  }
}
