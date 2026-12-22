import { z } from 'zod';
import { isoDateTime, uuid } from './common';

/**
 * 외부 AI 에이전트가 MCP 주소만으로 연결할 때 쓰는 OAuth 계약 (명세 F-11 외부 에이전트 연결).
 * 공개 클라이언트 + PKCE(S256)만 받는다. 클라이언트 비밀은 발급하지 않는다.
 */

/** 연결 유지 기간. 지나면 다시 로그인해 허용해야 한다. */
export const MCP_CONNECTION_DAYS = 90;
export const MCP_SCOPE = 'mcp';

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** 인가 코드를 받을 주소. https 또는 사용자 PC의 loopback(http)만 받아 javascript: 같은 주소를 막는다. */
export const isAllowedRedirectUri = (value: string): boolean => {
  try {
    const url = new URL(value);
    if (url.hash || url.username || url.password) return false;
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname));
  } catch {
    return false;
  }
};

/** 등록된 주소와 같은지 본다. loopback은 실행할 때마다 포트가 달라질 수 있어 포트만 무시한다 (RFC 8252 7.3). */
export const matchesRedirectUri = (registered: string, requested: string): boolean => {
  if (registered === requested) return true;
  if (!isAllowedRedirectUri(registered) || !isAllowedRedirectUri(requested)) return false;
  const [a, b] = [new URL(registered), new URL(requested)];
  if (a.protocol !== 'http:' || b.protocol !== 'http:') return false;
  a.port = '';
  b.port = '';
  return a.href === b.href;
};

/** 동적 클라이언트 등록 (RFC 7591). 모르는 필드는 무시한다. */
export const oauthRegisterBody = z.object({
  client_name: z.string().trim().max(200).optional(),
  redirect_uris: z.array(z.string().max(2000).refine(isAllowedRedirectUri)).min(1).max(10),
});
export type OauthRegisterBody = z.infer<typeof oauthRegisterBody>;

const pkceValue = z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/);

/** 토큰 요청 (form-urlencoded). */
export const oauthTokenBody = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    client_id: uuid,
    code: z.string().min(1).max(200),
    redirect_uri: z.string().max(2000),
    code_verifier: pkceValue,
    resource: z.string().max(2000).optional(),
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    client_id: uuid,
    refresh_token: z.string().min(1).max(200),
    resource: z.string().max(2000).optional(),
  }),
]);
export type OauthTokenBody = z.infer<typeof oauthTokenBody>;

/** 에이전트가 허용 화면(/oauth/authorize)에 붙여 보내는 값. 화면은 그대로 API에 넘기고 검증은 서버가 한다. */
export const oauthAuthorizeParams = z.object({
  response_type: z.literal('code', '[400] 지원하지 않는 연결 방식입니다.'),
  client_id: z.uuid('[400] 연결 요청이 올바르지 않습니다. 에이전트에서 다시 연결해 주세요.'),
  redirect_uri: z.string('[400] 연결 요청에 돌아갈 주소가 없습니다.').max(2000),
  code_challenge: z.string('[400] 보안 확인 값(PKCE)이 없는 연결 요청입니다.').regex(/^[A-Za-z0-9_-]{43}$/, '[400] 보안 확인 값(PKCE)이 올바르지 않습니다.'),
  code_challenge_method: z.literal('S256', '[400] 지원하지 않는 보안 확인 방식입니다.'),
  state: z.string().max(4000).optional(),
  resource: z.string().max(2000).optional(),
});
export type OauthAuthorizeParams = z.infer<typeof oauthAuthorizeParams>;

/** 허용 화면에 보여 줄 연결 요청 정보. 이름은 에이전트가 스스로 적은 값이라 돌아갈 주소(host)를 함께 보여 준다. */
export const oauthRequestDto = z.object({ clientName: z.string(), redirectHost: z.string() });
export type OauthRequestDto = z.infer<typeof oauthRequestDto>;

export const oauthDecisionBody = oauthAuthorizeParams.extend({ approve: z.boolean() });
export type OauthDecisionBody = z.infer<typeof oauthDecisionBody>;

export const oauthDecisionDto = z.object({ redirectUrl: z.string() });
export type OauthDecisionDto = z.infer<typeof oauthDecisionDto>;

export const mcpConnectionDto = z.object({
  id: uuid,
  clientName: z.string(),
  redirectHost: z.string(),
  connectedAt: isoDateTime,
  lastUsedAt: isoDateTime.nullable(),
  expiresAt: isoDateTime,
});
export type McpConnectionDto = z.infer<typeof mcpConnectionDto>;

/** 연결 화면 응답. mcpUrl은 에이전트에 붙여 넣을 주소다. */
export const mcpConnectionsDto = z.object({ mcpUrl: z.string(), connections: z.array(mcpConnectionDto) });
export type McpConnectionsDto = z.infer<typeof mcpConnectionsDto>;
