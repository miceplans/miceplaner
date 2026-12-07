import XLSX from 'xlsx-js-style';
import JSZip from 'jszip';
import type { RequestRow, RequestStatus } from './event-products-model';

const columns = [
  ['name', '품명'], ['part', '파트'], ['due', '마감일'], ['size', '사이즈'], ['qty', '수량'],
  ['material', '재질'], ['vendor', '발주업체'], ['contact', '업체 담당자(연락처)'], ['note', '비고'], ['negotiating', '협의중'], ['status', '상태'],
] as const;
const statuses: Record<RequestStatus, string> = { draft: '작성 중', pending: '승인 대기', success: '승인 완료', reject: '반려' };
const statusFrom = (value: string): RequestStatus => value.includes('승인 완료') || value === 'success' ? 'success' : value.includes('대기') || value === 'pending' ? 'pending' : value.includes('반려') || value === 'reject' ? 'reject' : 'draft';
const filename = (name: string) => name.trim().replace(/[\\/:*?"<>|\s]+/g, '-') || '행사';
const rowValues = (r: RequestRow) => [r.name, r.part, r.due, r.size, r.qty, r.material, r.vendor, r.contact, r.note, r.negotiating ? '예' : '아니오', statuses[r.status]];

export function exportProductsXlsx(eventName: string, rows: RequestRow[]) {
  const sheet = XLSX.utils.aoa_to_sheet([columns.map(([, label]) => label), ...rows.map(rowValues)]);
  sheet['!cols'] = [18, 12, 14, 24, 10, 26, 24, 32, 30, 12, 14].map((wch) => ({ wch }));
  for (let c = 0; c < columns.length; c++) {
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c })];
    if (cell) cell.s = { fill: { fgColor: { rgb: 'E9EEF5' } }, font: { bold: true, color: { rgb: '26344A' } }, alignment: { vertical: 'center' } };
  }
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } }) };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '제작물');
  XLSX.writeFile(book, `제작물-${filename(eventName)}.xlsx`);
}

type PptxSlide = { background: { color: string }; addText: (text: string, options: Record<string, unknown>) => void; addTable: (rows: { text: string; options?: Record<string, unknown> }[][], options: Record<string, unknown>) => void; addShape: (shape: string, options: Record<string, unknown>) => void };
type Pptx = { layout: string; author: string; subject: string; ShapeType: { rect: string }; addSlide: () => PptxSlide; writeFile: (options: { fileName: string }) => Promise<void> };
declare global { interface Window { PptxGenJS?: new () => Pptx; JSZip?: typeof JSZip } }

async function getPptx(): Promise<Pptx> {
  if (!window.PptxGenJS) {
    // The browser build of PptxGenJS expects JSZip as a global peer dependency.
    window.JSZip ??= JSZip;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/pptxgen.min.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('PPT 생성 모듈을 불러오지 못했습니다.'));
      document.head.appendChild(script);
    });
  }
  if (!window.PptxGenJS) throw new Error('PPT 생성 모듈을 찾을 수 없습니다.');
  return new window.PptxGenJS();
}

export async function exportProductsPptx(eventName: string, rows: RequestRow[]) {
  const ppt = await getPptx();
  ppt.layout = 'LAYOUT_WIDE';
  ppt.author = 'MICEPLANNER';
  ppt.subject = '행사 제작물 목록';
  const cover = ppt.addSlide();
  cover.background = { color: 'F5F7FB' };
  cover.addText('제작물 목록', { x: 0.7, y: 1.35, w: 11.8, h: 0.65, fontFace: 'Malgun Gothic', fontSize: 30, bold: true, color: '23334D' });
  cover.addText(eventName, { x: 0.7, y: 2.15, w: 11.8, h: 0.5, fontFace: 'Malgun Gothic', fontSize: 21, color: '56657A' });
  cover.addText(new Date().toLocaleDateString('ko-KR'), { x: 0.7, y: 6.65, w: 11.8, h: 0.3, fontFace: 'Malgun Gothic', fontSize: 11, color: '718096' });
  const pages = rows.length ? rows : [];
  for (let offset = 0; offset < pages.length; offset += 5) {
    const slide = ppt.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addText(`${eventName} · 제작물 ${offset + 1}–${Math.min(offset + 5, pages.length)}`, { x: 0.45, y: 0.25, w: 12.4, h: 0.4, fontFace: 'Malgun Gothic', fontSize: 18, bold: true, color: '23334D' });
    const data: { text: string; options?: Record<string, unknown> }[][] = [
      ['품명', '파트', '사이즈 · 수량', '재질 · 업체', '비고 · 상태'].map((text) => ({ text, options: { bold: true, color: 'FFFFFF', fill: '5A6F91' } })),
      ...pages.slice(offset, offset + 5).map((r) => [r.name, r.part, `${r.size}${r.qty ? ` · ${r.qty}` : ''}`, `${r.material}${r.vendor ? `\n${r.vendor}` : ''}`, `${r.note}${r.note ? '\n' : ''}${statuses[r.status]}`].map((text) => ({ text }))),
    ];
    slide.addTable(data, { x: 0.45, y: 0.95, w: 12.4, h: 5.7, rowH: 0.92, colW: [2.15, 1.05, 2.5, 3.2, 3.5], fontFace: 'Malgun Gothic', fontSize: 12, color: '253247', border: { type: 'solid', color: 'DCE3EC', pt: 0.7 }, fill: { color: 'FFFFFF' }, valign: 'middle', margin: 0.1 });
    slide.addShape(ppt.ShapeType.rect, { x: 0.45, y: 0.82, w: 12.4, h: 0.08, line: { color: '5A6F91', transparency: 100 }, fill: { color: '5A6F91' } });
  }
  await ppt.writeFile({ fileName: `제작물-${filename(eventName)}.pptx` });
}

const normalize = (v: unknown) => String(v ?? '').trim();
const key = (v: unknown) => normalize(v).replace(/[\s_*()（）·:：]/g, '').toLowerCase();
const aliases: Record<string, (typeof columns)[number][0]> = {
  품명: 'name', 항목: 'name', name: 'name', item: 'name', 파트: 'part', 구분: 'part', 마감일: 'due', 납기: 'due', due: 'due',
  사이즈: 'size', 규격: 'size', size: 'size', 수량: 'qty', qty: 'qty', 재질: 'material', 소재: 'material', material: 'material',
  발주업체: 'vendor', 업체: 'vendor', vendor: 'vendor', 업체담당자연락처: 'contact', 연락처: 'contact', contact: 'contact',
  비고: 'note', 메모: 'note', note: 'note', 협의중: 'negotiating', 상태: 'status',
};
function parsedRow(values: unknown[], header: unknown[]): RequestRow {
  const mapped = new Map<string, string>();
  header.forEach((h, i) => { const field = aliases[key(h)]; if (field) mapped.set(field, normalize(values[i])); });
  const pick = (field: string, fallbackIndex: number) => mapped.get(field) ?? normalize(values[fallbackIndex]);
  const name = pick('name', 0);
  const dueRaw = pick('due', 2);
  const due = /^\d{4}-\d{2}-\d{2}/.test(dueRaw) ? dueRaw.slice(0, 10) : dueRaw.replace(/^(\d{4})[./년-]\s*(\d{1,2})[./월-]\s*(\d{1,2}).*$/, (_, y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  const flag = pick('negotiating', 9).toLowerCase();
  return { id: crypto.randomUUID(), name, part: pick('part', 1) === '영상' ? '영상' : pick('part', 1) === '3D' ? '3D' : '디자인', due, size: pick('size', 3), qty: pick('qty', 4), material: pick('material', 5), vendor: pick('vendor', 6), contact: pick('contact', 7), note: pick('note', 8), negotiating: ['예', 'y', 'yes', 'true', '1', '협의중'].includes(flag), status: statusFrom(pick('status', 10)), };
}

export async function importProductsExcel(file: File): Promise<RequestRow[]> {
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const first = book.Sheets[book.SheetNames[0]!];
  if (!first) throw new Error('Excel 시트가 없습니다.');
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(first, { header: 1, raw: false, defval: '' });
  if (matrix.length < 2) throw new Error('가져올 제작물 행이 없습니다.');
  const rows = matrix.slice(1).filter((r) => r.some((v) => normalize(v))).map((r) => parsedRow(r, matrix[0] ?? []));
  if (!rows.length) throw new Error('가져올 제작물 행이 없습니다.');
  return rows;
}

export async function importProductsPptx(file: File): Promise<RequestRow[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  if (!slideNames.length) throw new Error('PPTX 슬라이드를 찾을 수 없습니다.');
  const rows: RequestRow[] = [];
  for (const name of slideNames.slice(1)) {
    const xml = await zip.file(name)!.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const elements = (root: Element | Document, localName: string) => [...root.getElementsByTagName('*')].filter((element) => element.localName === localName);
    const shapes = elements(doc, 'sp');
    const texts = shapes.map((shape) => {
      const label = elements(shape, 'cNvPr')[0]?.getAttribute('name') ?? '';
      const text = elements(shape, 'p').map((p) => elements(p, 't').map((t) => t.textContent ?? '').join('')).filter(Boolean).join('\n');
      return [label, text] as const;
    });
    const labeled = Object.fromEntries(texts);
    const nameText = labeled['Text 0'] ?? labeled['품명'] ?? '';
    const spec = labeled['Text 4'] ?? labeled['규격'] ?? '';
    const note = labeled['Text 6'] ?? labeled['비고'] ?? '';
    // PptxGenJS table export round-trips via the row/cell text in the table graphic frame.
    const tableRows = elements(doc, 'tr');
    if (tableRows.length > 1) {
      const cells = tableRows.slice(1).flatMap((tr) => {
        const cellTexts = elements(tr, 'tc').map((tc) => elements(tc, 't').map((t) => t.textContent ?? '').join('').trim());
        return cellTexts.length && cellTexts.some(Boolean) ? [cellTexts] : [];
      });
      for (const cell of cells) {
        const values = [cell[0] ?? '', cell[1] ?? '', cell[2] ?? '', cell[3] ?? '', cell[4] ?? ''];
        const tag = values[2].match(/^(.*?)(?:\s*·\s*(.*))?$/);
        const parts = values[3].split('\n');
        rows.push({ id: crypto.randomUUID(), name: values[0], part: values[1] === '영상' ? '영상' : values[1] === '3D' ? '3D' : '디자인', due: '', size: tag?.[1] ?? '', qty: tag?.[2] ?? '', material: parts[0] ?? '', vendor: parts[1] ?? '', contact: '', note: values[4].replace(/\n(?:작성 중|승인 대기|승인 완료|반려)$/, ''), negotiating: false, status: statusFrom(values[4].split('\n').at(-1) ?? ''), });
      }
      continue;
    }
    if (!nameText && !spec) continue;
    const field = (label: string) => spec.match(new RegExp(`${label}\\s*[：:]\\s*(.+?)(?=\\s{2,}\\/|$)`))?.[1]?.trim() ?? '';
    rows.push({ id: crypto.randomUUID(), name: nameText.trim(), part: '디자인', due: '', size: field('규격'), qty: spec.match(/수량\s*[：:]\s*(\S+)/)?.[1] ?? '', material: field('재질'), vendor: field('발주업체'), contact: field('연락처'), note: note.replace(/\n/g, ' ').trim(), negotiating: false, status: 'draft' });
  }
  if (!rows.length) throw new Error('제작물 슬라이드를 읽지 못했습니다. MICEPLANNER 제작물 PPTX인지 확인해 주세요.');
  return rows;
}

export function saveProductDraft(eventId: string, rows: RequestRow[]) {
  localStorage.setItem(`miceplans.product-draft.${eventId}`, JSON.stringify({ savedAt: new Date().toISOString(), rows }));
}
export function loadProductDraft(eventId: string): RequestRow[] | null {
  const raw = localStorage.getItem(`miceplans.product-draft.${eventId}`);
  if (!raw) return null;
  const data = JSON.parse(raw) as { rows?: unknown };
  if (!Array.isArray(data.rows)) throw new Error('저장된 임시 파일 형식이 올바르지 않습니다.');
  return data.rows as RequestRow[];
}
