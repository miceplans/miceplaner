/** 예산(원)을 천 단위 구분 기호로 보여 준다. 비어 있으면 빈 문자열이다. */
export function formatBudget(budget: number | null): string {
  return budget === null ? '' : budget.toLocaleString('ko-KR');
}

/** 입력창 문자열에서 숫자만 남겨 예산(원)으로 바꾼다. 숫자가 없으면 미정(null)이다. */
export function parseBudgetInput(text: string): number | null {
  const digits = text.replace(/\D/g, '').slice(0, 15);
  return digits === '' ? null : Number(digits);
}
