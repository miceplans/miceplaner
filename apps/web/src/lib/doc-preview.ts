/**
 * 변환 문서 첫 부분(Markdown)을 목록에 한두 줄로 보여 줄 평문으로 바꾼다.
 * 제목 기호·표 구분선·강조 기호를 걷어 내고 공백을 한 칸으로 줄인 뒤 max자에서 자른다.
 */
export function docPreview(markdown: string | null | undefined, max = 140): string {
  if (!markdown) return '';
  const text = markdown
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line)) // 표 구분선(| --- | --- |)
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s+/, '') // 제목
        .replace(/^\s*[-*+]\s+/, '') // 목록
        .replace(/\|/g, ' ') // 표 칸
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // 링크·이미지
        .replace(/[*_`~]+/g, ''), // 강조
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
