import { describe, expect, it } from 'vitest';
import type { ChatMsg, LlmClient } from './llm';
import { SUMMARY_MAX, summarizeDoc } from './summarize';

/** 받은 메시지를 기록하고 정해진 답을 조각내 내보내는 가짜 모델. */
const fake = (answer: string, seen: ChatMsg[][] = []): LlmClient => ({
  model: 'fake',
  async *stream({ messages }) {
    seen.push([...messages]);
    for (const part of answer.match(/.{1,4}/gsu) ?? []) yield { type: 'text', delta: part };
  },
});

describe('summarizeDoc', () => {
  it('이름은 가려 보내고 답에서 되돌린다', async () => {
    const seen: ChatMsg[][] = [];
    const out = await summarizeDoc(fake('<PERSON_001> PM이 맡은 3월 코엑스 행사 운영 계획서', seen), { title: '계획.docx', markdown: '담당: 홍길동\n장소: 코엑스', names: ['홍길동'] });
    expect(out).toBe('홍길동 PM이 맡은 3월 코엑스 행사 운영 계획서');
    const sent = JSON.stringify(seen[0]);
    expect(sent).not.toContain('홍길동');
    expect(sent).toContain('<PERSON_001>');
  });

  it('예산 줄은 보내지 않고 나머지 본문은 남긴다', async () => {
    const seen: ChatMsg[][] = [];
    await summarizeDoc(fake('요약', seen), { title: 'a', markdown: '장소: 코엑스\n예산: 3,000만원\n인원 500명', names: [] });
    const user = seen[0]!.find((m) => m.role === 'user')!.content as string;
    expect(user).toContain('장소: 코엑스');
    expect(user).toContain('인원 500명');
    expect(user).not.toContain('3,000');
  });

  it('따옴표·Markdown을 걷고 길면 자른다', async () => {
    expect(await summarizeDoc(fake('"**행사 개요**"\n'), { title: 'a', markdown: 'x', names: [] })).toBe('행사 개요');
    const long = await summarizeDoc(fake('가'.repeat(300)), { title: 'a', markdown: 'x', names: [] });
    expect(long).toHaveLength(SUMMARY_MAX);
    expect(long?.endsWith('…')).toBe(true);
  });

  it('답이 비면 null이다', async () => {
    expect(await summarizeDoc(fake('  '), { title: 'a', markdown: 'x', names: [] })).toBeNull();
  });
});
