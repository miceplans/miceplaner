import type { AuthSessionDto, ChatBody, ChatEvent, ClientDto, CreateEventBody, DocPageDto, EventListItemDto, FileDto, ProposalDto } from '@miceplans/contracts';
import { FILE_TOO_LARGE_MESSAGE } from '@miceplans/contracts/limits';

/** 빌드 시점에 정해지는 공개 주소다. 비밀 값은 두지 않는다. */
export const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';
export const collabUrl = process.env.NEXT_PUBLIC_COLLAB_URL ?? '';

const TOKEN_KEY = 'miceplans.token';

/**
 * 세션 토큰은 기본적으로 탭을 닫으면 사라지도록 sessionStorage에 둔다.
 * 자동 로그인을 고르면 브라우저를 다시 열어도 남도록 localStorage에 둔다. 두 곳에 동시에 두지 않는다.
 */
export const getToken = (): string | null =>
  typeof window === 'undefined' ? null : (window.sessionStorage.getItem(TOKEN_KEY) ?? window.localStorage.getItem(TOKEN_KEY));
export const setToken = (token: string, remember = false): void => {
  clearToken();
  (remember ? window.localStorage : window.sessionStorage).setItem(TOKEN_KEY, token);
};
export const clearToken = (): void => {
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(TOKEN_KEY);
};

/** 에이전트 연결 허용 화면. 로그인하고 나면 이 화면으로만 되돌아온다. */
export const OAUTH_AUTHORIZE_PATH = '/oauth/authorize';

/** 세션이 없을 때 갈 로그인 화면. 에이전트 연결 중이면 로그인 뒤 이어서 할 수 있게 현재 주소를 넘긴다. */
export const loginPath = ({ pathname, search }: Pick<Location, 'pathname' | 'search'> = window.location): string => {
  if (pathname.startsWith('/client')) return '/client/login';
  return pathname === OAUTH_AUTHORIZE_PATH ? `/login?next=${encodeURIComponent(pathname + search)}` : '/login';
};

/** 로그인 뒤 이동할 주소. 다른 사이트로 보내는 데 쓰이지 않게 허용 화면만 받는다. */
export const afterLoginPath = (search: string): string => {
  const next = new URLSearchParams(search).get('next');
  return next?.startsWith(`${OAUTH_AUTHORIZE_PATH}?`) ? next : '/';
};

const RENEW_AFTER_SECONDS = 24 * 3600;

/** 토큰 본문의 발급 시각(초). 읽지 못하면 0을 돌려 갱신 대상으로 본다. */
const issuedAt = (token: string): number => {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { iat?: unknown };
    return typeof payload.iat === 'number' ? payload.iat : 0;
  } catch {
    return 0;
  }
};

/**
 * 자동 로그인 토큰(localStorage)이면 하루에 한 번 새 30일 토큰으로 바꿔, 계속 쓰는 동안 로그아웃되지 않게 한다.
 * 서버가 401·403(퇴사·하이웍스 구성원 아님)을 주면 토큰을 지우고, 네트워크·서버 오류는 다음 기회에 다시 시도한다.
 */
export async function renewRememberedSession(): Promise<void> {
  if (typeof window === 'undefined' || !apiBase) return;
  const token = window.localStorage.getItem(TOKEN_KEY);
  if (!token || Date.now() / 1000 - issuedAt(token) < RENEW_AFTER_SECONDS) return;
  const res = await fetch(`${apiBase}/auth/refresh`, { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res) return;
  if (res.status === 401 || res.status === 403) {
    clearToken();
    window.location.replace(loginPath());
    return;
  }
  if (!res.ok) return;
  const session = (await res.json().catch(() => null)) as AuthSessionDto | null;
  // 갱신 중에 로그아웃했거나 다른 계정으로 바뀌었으면 덮어쓰지 않는다.
  if (session?.accessToken && window.localStorage.getItem(TOKEN_KEY) === token) setToken(session.accessToken, true);
}

export class ApiError extends Error {
  /** 서버가 본문에 준 오류 코드(예: 낙관적 잠금 충돌 VERSION_CONFLICT). */
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

/** 낙관적 잠금(version) 충돌만 '다른 사람이 먼저 바꿨다'로 본다. 같은 409라도 중복·검증 실패는 서버 문구를 보여 준다. */
export const isVersionConflict = (error: unknown): boolean => error instanceof ApiError && error.status === 409 && error.code === 'VERSION_CONFLICT';

/** 서버 오류 본문({ message, code })을 ApiError로 바꾼다. 문구가 없으면 상태 코드만 붙인다. */
export function apiErrorFrom(status: number, detail: { message?: unknown; code?: unknown } | null): ApiError {
  const code = typeof detail?.code === 'string' ? detail.code : undefined;
  const message = typeof detail?.message === 'string' && detail.message ? detail.message : `[${status}] 요청에 실패했습니다.`;
  return new ApiError(status, message, code);
}

export const STATUS_MESSAGE: Record<number, string> = {
  401: '[401] 로그인이 필요합니다.',
  403: '[403] 권한이 없습니다.',
  404: '[404] 대상을 찾을 수 없습니다.',
  409: '[409] 다른 사용자가 먼저 바꿨거나 이미 결정된 제안입니다.',
  429: '[429] AI 질의가 너무 잦습니다. 잠시 후 다시 시도해 주세요.',
  413: FILE_TOO_LARGE_MESSAGE,
  503: '[503] AI·파일 저장소 등 서버 기능이 설정되지 않았습니다.',
};

async function request(path: string, init: RequestInit): Promise<Response> {
  const token = getToken();
  if (!apiBase) throw new ApiError(0, '[503] API 주소(NEXT_PUBLIC_API_URL)가 설정되지 않았습니다.');
  if (!token) throw new ApiError(401, STATUS_MESSAGE[401]!);
  const res = await fetch(`${apiBase}${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}`, ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }) } });
  if (res.status === 401) {
    clearToken();
    window.location.replace(loginPath());
  }
  if (!res.ok) {
    throw apiErrorFrom(res.status, (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null);
  }
  return res;
}

/** SSE 본문에서 완성된 블록을 꺼내 이벤트로 바꾸고, 아직 덜 온 나머지를 돌려준다. */
export function parseSse(buffer: string): { events: ChatEvent[]; rest: string } {
  const blocks = buffer.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: ChatEvent[] = [];
  for (const block of blocks) {
    const data = block.split('\n').find((l) => l.startsWith('data: '));
    if (!data) continue;
    try {
      events.push(JSON.parse(data.slice(6)) as ChatEvent);
    } catch {
      // 깨진 블록은 건너뛴다.
    }
  }
  return { events, rest };
}

export async function streamChat(body: ChatBody, onEvent: (e: ChatEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await request('/ai/chat', { method: 'POST', body: JSON.stringify(body), signal });
  if (!res.body) throw new ApiError(res.status, '[502] 응답 본문이 없습니다.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const { events, rest } = parseSse(buffer);
    buffer = rest;
    events.forEach(onEvent);
  }
}

export async function decideProposal(id: string, action: 'approve' | 'reject'): Promise<ProposalDto> {
  return (await (await request(`/ai/proposals/${id}/${action}`, { method: 'POST', body: '{}' })).json()) as ProposalDto;
}

export async function getDocPage(docId: string): Promise<DocPageDto> {
  return (await (await request(`/docs/${docId}`, { method: 'GET' })).json()) as DocPageDto;
}

/** 이메일·비밀번호로 로그인하거나 가입한다. 성공하면 세션 토큰을 저장한다. 실패 사유는 서버 메시지를 그대로 쓴다. */
export async function signIn(mode: 'login' | 'register', body: { email: string; password: string; remember?: boolean }): Promise<AuthSessionDto> {
  if (!apiBase) throw new ApiError(0, 'API 주소(NEXT_PUBLIC_API_URL)가 설정되지 않았다');
  const res = await fetch(`${apiBase}/auth/${mode}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { message?: unknown } | null;
    throw new ApiError(res.status, typeof detail?.message === 'string' ? detail.message : `요청에 실패했다 (${res.status})`);
  }
  const session = (await res.json()) as AuthSessionDto;
  setToken(session.accessToken, body.remember);
  return session;
}

export async function listClients(): Promise<ClientDto[]> {
  return (await (await request('/clients', { method: 'GET' })).json()) as ClientDto[];
}

export async function createEvent(body: CreateEventBody): Promise<EventListItemDto> {
  return (await (await request('/events', { method: 'POST', body: JSON.stringify(body) })).json()) as EventListItemDto;
}

export async function listFiles(eventId: string): Promise<FileDto[]> {
  return (await (await request(`/events/${eventId}/files`, { method: 'GET' })).json()) as FileDto[];
}

export async function uploadFile(eventId: string, file: File): Promise<FileDto> {
  const form = new FormData();
  form.append('file', file);
  return (await (await request(`/events/${eventId}/files`, { method: 'POST', body: form })).json()) as FileDto;
}

export async function deleteFile(id: string): Promise<void> {
  await request(`/files/${id}`, { method: 'DELETE' });
}

/** 토큰이 헤더에 있어야 해서 링크 대신 받아서 저장한다. */
export async function downloadFile(file: Pick<FileDto, 'id' | 'name'>): Promise<void> {
  const blob = await (await request(`/files/${file.id}/download`, { method: 'GET' })).blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
}
