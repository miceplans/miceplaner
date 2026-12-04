import { describe, expect, it } from 'vitest';
import { shouldConnectRealtime } from './realtime';

describe('shouldConnectRealtime', () => {
  it('내부 화면에서 주소와 토큰이 있으면 연결한다', () => {
    expect(shouldConnectRealtime('/', 'https://rt.example.test', 'token')).toBe(true);
    expect(shouldConnectRealtime('/notifications', 'https://rt.example.test', 'token')).toBe(true);
  });
  it('주소나 토큰이 없으면 연결하지 않는다', () => {
    expect(shouldConnectRealtime('/', '', 'token')).toBe(false);
    expect(shouldConnectRealtime('/', 'https://rt.example.test', null)).toBe(false);
  });
  it('Client 포털 화면에서는 연결하지 않는다', () => {
    expect(shouldConnectRealtime('/client/dashboard', 'https://rt.example.test', 'token')).toBe(false);
  });
});
