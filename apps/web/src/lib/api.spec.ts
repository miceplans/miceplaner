import { describe, expect, it } from 'vitest';
import { ApiError, apiErrorFrom, isVersionConflict, parseSse } from './api';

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
