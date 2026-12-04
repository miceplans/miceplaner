'use client';

import { io, type Socket } from 'socket.io-client';
import { getToken } from './api';

/** 실시간 서버(apps/realtime)의 공개 주소. 빌드 시점에 정해지며 비밀 값은 두지 않는다. */
export const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL ?? '';

/** 내부 화면에서 주소와 토큰이 모두 있을 때만 연결한다. Client 포털은 실시간 채널을 쓰지 않는다(F-06). */
export function shouldConnectRealtime(pathname: string, url: string, token: string | null): boolean {
  return Boolean(url && token) && !pathname.startsWith('/client');
}

/**
 * 실시간 서버에 연결한다. 재연결 때도 최신 토큰을 쓰도록 auth를 함수로 넘긴다.
 * WebSocket만 써서 데스크톱 CSP에 wss 출처 하나만 열면 되게 한다.
 */
export function connectRealtime(): Socket | null {
  if (typeof window === 'undefined' || !shouldConnectRealtime(window.location.pathname, realtimeUrl, getToken())) return null;
  return io(realtimeUrl, { transports: ['websocket'], auth: (cb) => cb({ token: getToken() }) });
}
