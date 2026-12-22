import { describe, expect, it } from 'vitest';
import { afterLoginPath, ApiError, apiErrorFrom, isVersionConflict, loginPath, parseSse } from './api';

describe('parseSse', () => {
  it('완성된 블록만 이벤트로 바꾸고 나머지는 남긴다', () => {
    const { events, rest } = parseSse('event: text\ndata: {"type":"text","delta":"안"}\n\nevent: text\ndata: {"type":"te');
    expect(events).toEqual([{ type: 'text', delta: '안' }]);
    expect(rest).toBe('event: text\ndata: {"type":"te');
  });
  it('깨진 JSON과 data 없는 블록은 건너뛴다', () => {
    const { events } = parseSse('data: {oops\n\n: ping\n\nevent: done\ndata: {"type":"done"}\n\n');
    expect(events).toEqual([{ type: 'done' }]);
  });
});

describe('API 오류 분류', () => {
  it('version 충돌(VERSION_CONFLICT)만 충돌로 본다', () => {
    const conflict = apiErrorFrom(409, { code: 'VERSION_CONFLICT', currentVersion: 3 } as { code: string });
    expect(conflict).toBeInstanceOf(ApiError);
    expect(conflict.message).toBe('[409] 요청에 실패했습니다.');
    expect(isVersionConflict(conflict)).toBe(true);
  });
  it('담당자 검증·중복 id 같은 다른 409는 서버 문구를 지니고 충돌이 아니다', () => {
    const member = apiErrorFrom(409, { message: '담당자는 행사 멤버여야 한다' });
    expect(member.message).toBe('담당자는 행사 멤버여야 한다');
    expect(isVersionConflict(member)).toBe(false);
    expect(isVersionConflict(apiErrorFrom(409, { message: 'duplicate key value violates unique constraint "event_items_pkey"' }))).toBe(false);
    expect(isVersionConflict(new Error('x'))).toBe(false);
  });
});

describe('에이전트 연결 중 로그인', () => {
  it('허용 화면의 주소는 로그인 뒤 그대로 되돌아온다', () => {
    const search = '?client_id=1&state=a%20b%26c';
    const login = loginPath({ pathname: '/oauth/authorize', search });
    expect(afterLoginPath(login.slice('/login'.length))).toBe(`/oauth/authorize${search}`);
  });
  it('다른 화면과 다른 사이트로는 되돌아가지 않는다', () => {
    expect(loginPath({ pathname: '/links', search: '?a=1' })).toBe('/login');
    expect(loginPath({ pathname: '/client/events', search: '' })).toBe('/client/login');
    for (const next of ['https://evil.example/', '//evil.example', '/oauth/authorize.evil', '/links']) expect(afterLoginPath(`?next=${encodeURIComponent(next)}`)).toBe('/');
    expect(afterLoginPath('')).toBe('/');
  });
});
