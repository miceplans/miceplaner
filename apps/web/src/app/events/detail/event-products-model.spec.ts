import { describe, expect, it } from 'vitest';
import { canRequest, missingFields, replacePartRows, type RequestRow } from './event-products-model';

const row: RequestRow = { id: '1', name: '배너', part: '디자인', due: '', size: 'A1', qty: '', material: '천', vendor: '', contact: '', note: '', negotiating: false, status: 'draft' };

describe('디자인 요청 보내기', () => {
  it('품명·사이즈·재질이 비어 있으면 알려 준다', () => {
    expect(missingFields(row)).toEqual([]);
    expect(missingFields({ ...row, name: ' ', material: '' })).toEqual(['품명', '재질']);
  });
  it('작성 중이거나 반려된 요청만 보낼 수 있다', () => {
    expect((['draft', 'pending', 'success', 'reject'] as const).map((status) => canRequest({ ...row, status }))).toEqual([true, false, false, true]);
  });
});

describe('파트별 불러오기', () => {
  const video: RequestRow = { ...row, id: '2', part: '영상' };
  it('그 파트의 행만 바꾸고 불러온 행을 그 파트로 넣는다', () => {
    expect(replacePartRows([row, video], '영상', [{ ...row, id: '3' }])).toEqual([row, { ...row, id: '3', part: '영상' }]);
  });
  it('전체에서는 모두 바꾼다', () => {
    expect(replacePartRows([row, video], '전체', [video])).toEqual([video]);
  });
});
