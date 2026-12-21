import { describe, expect, it } from 'vitest';
import { isAllowedRedirectUri, matchesRedirectUri } from './oauth';

describe('에이전트 연결 주소 (F-11)', () => {
  it('https와 사용자 PC의 http만 받는다', () => {
    for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:3118/callback', 'http://127.0.0.1/cb', 'http://[::1]:80/cb']) expect(isAllowedRedirectUri(ok), ok).toBe(true);
    for (const bad of ['http://a.example/cb', 'javascript:alert(1)', 'data:text/html,x', 'https://u:p@a.example/', 'https://a.example/#f', 'http://localhost.evil.example/', 'cb']) expect(isAllowedRedirectUri(bad), bad).toBe(false);
  });
  it('등록 주소와 정확히 같아야 하고, 사용자 PC 주소만 포트가 달라도 된다', () => {
    expect(matchesRedirectUri('http://localhost:1/cb', 'http://localhost:2/cb')).toBe(true);
    expect(matchesRedirectUri('http://localhost:1/cb', 'http://localhost:1/other')).toBe(false);
    expect(matchesRedirectUri('http://localhost:1/cb', 'http://127.0.0.1:1/cb')).toBe(false);
    expect(matchesRedirectUri('https://a.example/cb', 'https://a.example:8443/cb')).toBe(false);
    expect(matchesRedirectUri('https://a.example/cb', 'https://a.example/cb/')).toBe(false);
  });
});
