/**
 * 예전 `행사 정보` 탭의 표는 이 브라우저(localStorage)에만 저장되어 AI가 읽지 못했다.
 * 탭을 `자료 파일`로 합치면서, 남아 있는 표를 CSV 자료 파일로 옮길 수 있게 읽고 지우는 도구만 남긴다.
 */
export const legacySheetKey = (eventId: string) => `miceplans.eventInfo.${eventId}`;

const escapeCell = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);

/** 저장된 표를 CSV로 바꾼다. 끝의 빈 행·열은 버리고, 내용이 하나도 없으면 null이다. */
export function legacySheetCsv(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  const grid = raw.map((row) => (Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell))) : []));
  let rows = grid.length;
  while (rows > 0 && grid[rows - 1]!.every((cell) => !cell.trim())) rows--;
  if (!rows) return null;
  const used = grid.slice(0, rows);
  const cols = Math.max(...used.map((row) => row.reduce((last, cell, i) => (cell.trim() ? i + 1 : last), 0)));
  return used.map((row) => Array.from({ length: cols }, (_, c) => escapeCell(row[c] ?? '')).join(',')).join('\n');
}

/** 이 브라우저에 남은 표를 CSV로 읽는다. 없거나 비었거나 깨졌으면 null이다. */
export function readLegacySheet(eventId: string): string | null {
  try {
    const raw = window.localStorage.getItem(legacySheetKey(eventId));
    return raw ? legacySheetCsv(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function clearLegacySheet(eventId: string): void {
  window.localStorage.removeItem(legacySheetKey(eventId));
}
