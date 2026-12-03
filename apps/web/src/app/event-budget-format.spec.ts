import { describe, expect, it } from 'vitest';
import { formatBudget, parseBudgetInput } from './event-budget-format';

describe('event budget format', () => {
  it('천 단위 구분 기호로 보여 준다', () => {
    expect(formatBudget(12_500_000)).toBe('12,500,000');
    expect(formatBudget(0)).toBe('0');
    expect(formatBudget(null)).toBe('');
  });

  it('숫자만 남겨 읽고 비면 미정이다', () => {
    expect(parseBudgetInput('12,500,000원')).toBe(12_500_000);
    expect(parseBudgetInput('')).toBeNull();
    expect(parseBudgetInput('원')).toBeNull();
    expect(parseBudgetInput('9'.repeat(20))).toBe(999_999_999_999_999);
  });
});
