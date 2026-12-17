import XLSX from 'xlsx-js-style';
import JSZip from 'jszip';
import type { RequestRow, RequestStatus } from './event-products-model';
import type { PartFilter } from './event-parts';

const columns = [
  ['name', '품명'], ['part', '파트'], ['due', '마감일'], ['size', '사이즈'], ['qty', '수량'],
  ['material', '재질'], ['vendor', '발주업체'], ['contact', '업체 담당자(연락처)'], ['note', '비고'], ['negotiating', '협의중'], ['status', '상태'],
] as const;
const statuses: Record<RequestStatus, string> = { draft: '작성 중', pending: '승인 대기', success: '승인 완료', reject: '반려' };
const statusFrom = (value: string): RequestStatus => value.includes('승인 완료') || value === 'success' ? 'success' : value.includes('대기') || value === 'pending' ? 'pending' : value.includes('반려') || value === 'reject' ? 'reject' : 'draft';
const filename = (name: string) => name.trim().replace(/[\\/:*?"<>|\s]+/g, '-') || '행사';
const pptFilename = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, '-') || '제작물 리스트';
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

const PPTX_TEMPLATE = '/assets/design-list-template.pptx';
const EMU_PER_INCH = 914400;
const SLIDE_WIDTH_EMU = 9144000;
const slideFile = (index: number) => `ppt/slides/slide${index}.xml`;

function findShape(doc: Document, name: string) {
  return [...doc.getElementsByTagName('*')].find((node) => node.localName === 'sp' && [...node.getElementsByTagName('*')].some((child) => child.localName === 'cNvPr' && child.getAttribute('name') === name)) as Element | undefined;
}

function setShapeText(doc: Document, name: string, value: string) {
  const shape = findShape(doc, name);
  const runs = shape ? [...shape.getElementsByTagName('*')].filter((node) => node.localName === 't') : [];
  if (!runs.length) return;
  runs[0]!.textContent = value;
  for (const run of runs.slice(1)) run.textContent = '';
}

function setShapeGeometry(doc: Document, name: string, x: number, y: number, width: number, height?: number) {
  const shape = findShape(doc, name);
  const elements = shape ? [...shape.getElementsByTagName('*')] : [];
  const off = elements.find((node) => node.localName === 'off');
  const ext = elements.find((node) => node.localName === 'ext');
  if (!off || !ext) return;
  off.setAttribute('x', String(Math.round(x * EMU_PER_INCH)));
  off.setAttribute('y', String(Math.round(y * EMU_PER_INCH)));
  ext.setAttribute('cx', String(Math.round(width * EMU_PER_INCH)));
  if (height !== undefined) ext.setAttribute('cy', String(Math.round(height * EMU_PER_INCH)));
}

function updateCover(doc: Document, eventName: string, project: { period?: string; place?: string; pm?: string; org?: string }) {
  const date = new Intl.DateTimeFormat('ko-KR').format(new Date());
  setShapeText(doc, 'Text 0', date);
  setShapeText(doc, 'Text 1', project.pm ?? '');
  setShapeText(doc, 'Text 2', eventName);
  setShapeText(doc, 'Text 3', [project.period, project.place].filter(Boolean).join(', '));
  setShapeText(doc, 'Text 5', project.org ?? '');
}

function updateProductSlide(doc: Document, eventName: string, row: RequestRow) {
  setShapeText(doc, 'Text 0', row.name);
  setShapeText(doc, 'Text 1', eventName);
  setShapeText(doc, 'Text 4', `규격: ${row.size}  /  수량: ${row.qty}  /  재질: ${row.material}  /  발주업체: ${row.vendor}  /  연락처: ${row.contact}`);
  setShapeText(doc, 'Text 5', row.note);

  const targetSize = row.size.includes('(') ? row.size.match(/\((.*?)\)/)?.[1] ?? row.size : row.size;
  const nums = targetSize.match(/\d+(?:\.\d+)?/g);
  if (nums && nums.length >= 2) {
    const widthMm = Number(nums[0]);
    const heightMm = Number(nums[1]);
    let rectW = widthMm * 0.03937;
    let rectH = heightMm * 0.03937;
    const scale = Math.min(widthMm > 210 && rectW > 8 ? 8 / rectW : 1, heightMm > 120 && rectH > 3.5 ? 3.5 / rectH : 1);
    rectW *= scale;
    rectH *= scale;
    const rectX = (SLIDE_WIDTH_EMU / EMU_PER_INCH - rectW) / 2;
    const rectY = 1.2 + (3.5 - rectH) / 2;
    setShapeGeometry(doc, 'Shape 6', rectX, rectY, rectW, rectH);
    setShapeGeometry(doc, 'Text 7', rectX, rectY + rectH + 0.1, rectW);
    setShapeText(doc, 'Text 7', `${widthMm} x ${heightMm} (mm)`);
  } else {
    setShapeGeometry(doc, 'Shape 6', 4.25, 2.2, 1.5, 1.5);
    setShapeGeometry(doc, 'Text 7', 4.25, 3.8, 1.5);
    setShapeText(doc, 'Text 7', row.size.includes('현장 실측') ? '현장실측 필요' : row.size.includes('협의중') ? '사이즈 협의중' : row.size);
  }
}

function xmlText(doc: Document) {
  return new XMLSerializer().serializeToString(doc);
}

export async function exportProductsPptx(eventName: string, rows: RequestRow[], project: { period?: string; place?: string; pm?: string; org?: string } = {}) {
  const response = await fetch(PPTX_TEMPLATE);
  if (!response.ok) throw new Error('PPT 기준 템플릿을 불러오지 못했습니다.');
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const projName = eventName.trim() || '제작물 리스트';
  const parser = new DOMParser();
  const coverFile = zip.file(slideFile(1));
  const productFile = zip.file(slideFile(2));
  const presentationFile = zip.file('ppt/presentation.xml');
  const presentationRelsFile = zip.file('ppt/_rels/presentation.xml.rels');
  const contentTypesFile = zip.file('[Content_Types].xml');
  const productRels = zip.file('ppt/slides/_rels/slide2.xml.rels');
  if (!coverFile || !productFile || !presentationFile || !presentationRelsFile || !contentTypesFile || !productRels) throw new Error('PPT 기준 템플릿 구조가 올바르지 않습니다.');

  const coverDoc = parser.parseFromString(await coverFile.async('string'), 'application/xml');
  updateCover(coverDoc, projName, project);
  zip.file(slideFile(1), xmlText(coverDoc));

  const originalRels = await productRels.async('string');
  const presentationDoc = parser.parseFromString(await presentationFile.async('string'), 'application/xml');
  const relsDoc = parser.parseFromString(await presentationRelsFile.async('string'), 'application/xml');
  const typesDoc = parser.parseFromString(await contentTypesFile.async('string'), 'application/xml');
  const slideList = [...presentationDoc.getElementsByTagName('*')].find((el) => el.localName === 'sldIdLst');
  const relationshipParent = relsDoc.documentElement;
  const overrides = [...typesDoc.getElementsByTagName('*')].filter((el) => el.localName === 'Override');
  const slideIdBase = Math.max(255, ...[...presentationDoc.getElementsByTagName('*')].filter((el) => el.localName === 'sldId').map((el) => Number(el.getAttribute('id')) || 0));
  const relIdBase = Math.max(0, ...[...relationshipParent.children].map((el) => Number(el.getAttribute('Id')?.replace('rId', '')) || 0));
  const relationshipNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const presentationNs = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const officeRelNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const contentTypeNs = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const templateSlideXml = await productFile.async('string');

  rows.forEach((row, index) => {
    const slideNumber = index + 2;
    const doc = parser.parseFromString(templateSlideXml, 'application/xml');
    updateProductSlide(doc, projName, row);
    zip.file(slideFile(slideNumber), xmlText(doc));
    if (slideNumber > 2) {
      const rels = parser.parseFromString(originalRels, 'application/xml');
      for (const rel of [...rels.getElementsByTagName('*')].filter((el) => el.localName === 'Relationship' && el.getAttribute('Type')?.endsWith('/notesSlide'))) rel.remove();
      zip.file(`ppt/slides/_rels/slide${slideNumber}.xml.rels`, xmlText(rels));
    }
    if (slideList && index > 0) {
      const id = slideIdBase + index;
      const relId = `rId${relIdBase + index}`;
      const slideId = presentationDoc.createElementNS(presentationNs, 'p:sldId');
      slideId.setAttribute('id', String(id));
      slideId.setAttributeNS(officeRelNs, 'r:id', relId);
      slideList.appendChild(slideId);
      const rel = relsDoc.createElementNS(relationshipNs, 'Relationship');
      rel.setAttribute('Id', relId);
      rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide');
      rel.setAttribute('Target', `slides/slide${slideNumber}.xml`);
      relationshipParent.appendChild(rel);
    }
    if (slideNumber > 2 && !overrides.some((el) => el.getAttribute('PartName') === `/${slideFile(slideNumber)}`)) {
      const override = typesDoc.createElementNS(contentTypeNs, 'Override');
      override.setAttribute('PartName', `/${slideFile(slideNumber)}`);
      override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
      typesDoc.documentElement.appendChild(override);
    }
  });

  if (!rows.length && slideList) {
    for (const id of [...slideList.children].filter((el) => el.localName === 'sldId' && el.getAttributeNS(officeRelNs, 'id') === 'rId3')) id.remove();
    for (const rel of [...relationshipParent.children].filter((el) => el.getAttribute('Target') === 'slides/slide2.xml')) rel.remove();
    for (const override of overrides.filter((el) => el.getAttribute('PartName') === '/ppt/slides/slide2.xml')) override.remove();
    zip.remove(slideFile(2));
    zip.remove('ppt/slides/_rels/slide2.xml.rels');
  }

  zip.file('ppt/presentation.xml', xmlText(presentationDoc));
  zip.file('ppt/_rels/presentation.xml.rels', xmlText(relsDoc));
  zip.file('[Content_Types].xml', xmlText(typesDoc));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${pptFilename(projName)}_발주가이드.pptx`;
  anchor.click();
  URL.revokeObjectURL(url);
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

const draftKey = (eventId: string, part: PartFilter) => `miceplans.product-draft.${eventId}${part === '전체' ? '' : `:${part}`}`;

/** 임시 저장은 파트별로 따로 둔다. */
export function saveProductDraft(eventId: string, rows: RequestRow[], part: PartFilter = '전체') {
  localStorage.setItem(draftKey(eventId, part), JSON.stringify({ savedAt: new Date().toISOString(), rows }));
}
export function loadProductDraft(eventId: string, part: PartFilter = '전체'): RequestRow[] | null {
  const raw = localStorage.getItem(draftKey(eventId, part));
  if (!raw) {
    // 파트를 나누기 전에 저장한 임시 항목에서는 이 파트의 행만 꺼낸다.
    const rows = part === '전체' ? null : loadProductDraft(eventId)?.filter((row) => row.part === part);
    return rows?.length ? rows : null;
  }
  const data = JSON.parse(raw) as { rows?: unknown };
  if (!Array.isArray(data.rows)) throw new Error('저장된 임시 파일 형식이 올바르지 않습니다.');
  return data.rows as RequestRow[];
}
