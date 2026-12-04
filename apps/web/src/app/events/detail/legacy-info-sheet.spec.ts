import { describe, expect, it } from 'vitest';
import { legacySheetCsv } from './legacy-info-sheet';

describe('예전 행사 정보 표 옮기기', () => {
  it('배열이 아니거나 모두 비었으면 null이다', () => {
    expect(legacySheetCsv(undefined)).toBeNull();
    expect(legacySheetCsv({})).toBeNull();
    expect(legacySheetCsv([['', ' '], ['', '']])).toBeNull();
  });

  it('끝의 빈 행·열을 버린다', () => {
    expect(legacySheetCsv([['장소', '코엑스', '', ''], ['인원', '', '', ''], ['', '', '', '']])).toBe('장소,코엑스\n인원,');
  });

  it('쉼표·따옴표·줄바꿈이 있는 칸은 따옴표로 감싼다', () => {
    expect(legacySheetCsv([['a,b', 'say "hi"', 'x\ny']])).toBe('"a,b","say ""hi""","x\ny"');
  });
});
