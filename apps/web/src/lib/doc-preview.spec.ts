import { describe, expect, it } from 'vitest';
import { docPreview } from './doc-preview';

describe('자료 파일 미리보기', () => {
  it('비어 있으면 빈 문자열이다', () => {
    expect(docPreview(null)).toBe('');
    expect(docPreview('')).toBe('');
  });

  it('제목·목록·강조·링크 기호를 걷어 낸다', () => {
    expect(docPreview('# 행사 개요\n\n- **장소**: [코엑스](https://x.test)\n- `기간`: 3일')).toBe('행사 개요 장소: 코엑스 기간: 3일');
  });

  it('표는 구분선을 빼고 칸을 공백으로 잇는다', () => {
    expect(docPreview('| 항목 | 내용 |\n| --- | --- |\n| 장소 | 코엑스 |')).toBe('항목 내용 장소 코엑스');
  });

  it('길면 잘라서 말줄임표를 붙인다', () => {
    expect(docPreview('가'.repeat(10), 5)).toBe('가가가가가…');
  });
});
