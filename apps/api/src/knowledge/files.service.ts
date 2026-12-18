import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import {
  FILE_CHUNK_TOO_LARGE_MESSAGE, FILE_TOO_LARGE_MESSAGE, LARGE_FILE_TOO_LARGE_MESSAGE, MAX_FILE_BYTES, MAX_FILE_MB, MAX_LARGE_FILE_BYTES,
  FILE_UPLOAD_CHUNK_BYTES, DOWNLOAD_RANGE_BYTES, fileDto,
  type CompleteFileUploadBody, type FileUploadPartQuery, type FileUploadTokenQuery, type ListFilesQuery, type MoveFileBody, type StartFileUploadBody, type StartFileUploadResult,
} from '@miceplans/contracts';
import { canEditWiki } from '@miceplans/domain';
import { eventRole, getFile, getFileByStorageKey, getItem, insertFile, listFiles, moveFile, softDeleteFile, withContext, type Pool, type PoolClient } from '@miceplans/db';
import { SUPPORTED_EXTENSIONS } from '@miceplans/knowledge/parse';
import type { ObjectStore } from '@miceplans/storage';
import { AuthUser, requireInternal } from '../common/auth';
import { assertFound, assertOk, mapDbError, RangeNotSatisfiableException } from '../common/http';
import { config } from '../config';
import { DB_POOL, OBJECT_STORE } from '../tokens';
import { JobQueue } from './job-queue';

export type Upload = { originalname: string; mimetype: string; size: number; buffer: Buffer };

/** 경로 구분자와 제어 문자를 없앤다. */
export const sanitizeFileName = (name: string): string =>
  [...name].map((c) => (c === '/' || c === '\\' || c.charCodeAt(0) < 32 ? '_' : c)).join('').trim().slice(0, 200);

/** multer는 파일명을 latin1으로 해석하므로 UTF-8로 되돌린 뒤 정리한다. JSON으로 오는 이름은 sanitizeFileName을 쓴다. */
export const cleanFileName = (raw: string): string => sanitizeFileName(Buffer.from(raw, 'latin1').toString('utf8'));

/** 청크 업로드 진행 토큰의 내용. 저장소 자격 증명이 아니라 서버가 서명한 진행 상태다(24시간 유효). */
type UploadToken = {
  /** 최종 원본 객체 키 */
  k: string;
  /** 임시 조각의 접두사 */
  p: string;
  ev: string;
  n: string;
  m: string;
  s: number;
  i: string | null;
  u: string;
  /** 만료 시각(ms epoch) */
  x: number;
};

const signUploadToken = (t: UploadToken): string => {
  const body = Buffer.from(JSON.stringify(t)).toString('base64url');
  const sig = createHmac('sha256', config.jwtSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
};

const badToken = () => new BadRequestException('[400] 업로드 토큰이 올바르지 않습니다. 처음부터 다시 올리세요.');

const verifyUploadToken = (token: string): UploadToken => {
  const [body, sig] = token.split('.');
  if (!body || !sig) throw badToken();
  const expected = createHmac('sha256', config.jwtSecret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw badToken();
  let parsed: UploadToken;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as UploadToken;
  } catch {
    throw badToken();
  }
  if (typeof parsed.x !== 'number' || parsed.x < Date.now()) throw new BadRequestException('[400] 업로드 토큰이 만료되었습니다. 처음부터 다시 올리세요.');
  return parsed;
};

/**
 * 파일 업로드와 목록·다운로드·삭제 (명세 F-10). 원본은 저장소에 두고, 변환은 worker가 비동기로 한다.
 * 변환 결과는 위키와 같은 event_docs·청크 RLS를 따르므로 검색과 출처가 권한을 우회하지 않는다.
 */
@Injectable()
export class FilesService {
  constructor(
    @Inject(DB_POOL) private readonly pool: Pool,
    @Inject(OBJECT_STORE) private readonly store: ObjectStore | null,
    @Inject(JobQueue) private readonly queue: JobQueue,
  ) {}

  private run<T>(user: AuthUser, fn: (db: PoolClient) => Promise<T>): Promise<T> {
    return withContext(this.pool, user, fn).catch((error) => mapDbError(error));
  }

  private requireStore(): ObjectStore {
    if (!this.store) throw new ServiceUnavailableException('[503] 파일 저장소가 설정되지 않았습니다 (S3_BUCKET 또는 FILES_DIR).');
    return this.store;
  }

  async upload(user: AuthUser, eventId: string, file: Upload | undefined, itemId: string | null) {
    requireInternal(user);
    if (!file) throw new BadRequestException('[400] file 필드로 파일을 보내야 합니다.');
    if (file.size > MAX_FILE_BYTES) throw new PayloadTooLargeException(FILE_TOO_LARGE_MESSAGE);
    const name = cleanFileName(file.originalname);
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (!name.includes('.') || !(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) throw new BadRequestException(`[415] 지원하는 형식: ${SUPPORTED_EXTENSIONS.join(', ')}`);
    const store = this.requireStore();

    // 권한(PM·AM)은 행 삽입 전에 확인한다. 원본은 권한 확인 뒤에만 저장소에 올린다.
    await this.run(user, async (db) => {
      if (!canEditWiki(await eventRole(db, eventId))) throw new ForbiddenException('[403] 파일 업로드는 PM·AM만 할 수 있습니다.');
      if (itemId) assertFound(await getItem(db, itemId), '첨부 대상 항목');
    });
    const storageKey = `events/${eventId}/${randomUUID()}`;
    await store.put(storageKey, file.buffer, file.mimetype);
    let created;
    try {
      created = await this.run(user, (db) => insertFile(db, { eventId, itemId, name, mime: file.mimetype, sizeBytes: file.size, storageKey, storageCompressed: true, uploadedBy: user.userId }));
      await this.queue.parseFile({ fileId: created.id, ctx: { workspaceId: user.workspaceId, userId: user.userId, role: user.role } });
    } catch (error) {
      await store.delete(storageKey).catch(() => undefined); // 고아 객체를 남기지 않는다
      if (created) await this.run(user, (db) => softDeleteFile(db, user.userId, created!.id)).catch(() => undefined);
      throw error;
    }
    return fileDto.parse(created);
  }

  /**
   * 4MB 초과 파일의 청크 업로드를 시작한다 (명세 F-10, 2026-12-17 확정).
   * Vercel 본문 상한(4.5MB) 때문에 한 요청으로 4MB를 넘길 수 없어, 브라우저가 `FILE_UPLOAD_CHUNK_BYTES` 조각으로 쪼개
   * 올리고 서버가 조각을 모아 저장하는 경로다. 세션 인증을 유지하므로 서명 URL을 브라우저에 주지 않는다.
   * 업로드 자체는 이미 `upload()`와 같은 권한(PM·AM)과 형식 검사를 거친다.
   */
  async startUpload(user: AuthUser, eventId: string, body: StartFileUploadBody): Promise<StartFileUploadResult> {
    requireInternal(user);
    const name = sanitizeFileName(body.name);
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (!name.includes('.') || !(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) throw new BadRequestException(`[415] 지원하는 형식: ${SUPPORTED_EXTENSIONS.join(', ')}`);
    if (body.sizeBytes > MAX_LARGE_FILE_BYTES) throw new PayloadTooLargeException(LARGE_FILE_TOO_LARGE_MESSAGE);
    this.requireStore(); // 저장소 설정이 없으면 503으로 일찍 알린다

    await this.run(user, async (db) => {
      if (!canEditWiki(await eventRole(db, eventId))) throw new ForbiddenException('[403] 파일 업로드는 PM·AM만 할 수 있습니다.');
      if (body.itemId) assertFound(await getItem(db, body.itemId), '첨부 대상 항목');
    });
    const id = randomUUID();
    // 응답 헤더에 그대로 쓰이므로 제어 문자는 뗀다. 클라이언트가 본 MIME은 신뢰하지 않고 형식은 확장자로만 판정한다(F-10).
    // no-control-regex를 피해 charCode로 제어 문자를 뗀다.
    const mime = [...(typeof body.mime === 'string' ? body.mime : '')].filter((c) => { const code = c.charCodeAt(0); return code > 31 && code !== 127; }).join('').slice(0, 100);
    const token = signUploadToken({
      k: `events/${eventId}/${id}`,
      p: `events/.parts/${eventId}/${id}`,
      ev: eventId,
      n: name,
      m: mime,
      s: body.sizeBytes,
      i: body.itemId ?? null,
      u: user.userId,
      x: Date.now() + 24 * 3600 * 1000,
    });
    return { uploadToken: token, chunkSizeBytes: FILE_UPLOAD_CHUNK_BYTES, maxFileBytes: MAX_LARGE_FILE_BYTES };
  }

  /** 조각 하나를 받아 임시 저장한다. 조각은 압축 없이 그대로 두고, 완성 때 합쳐 저장한다. */
  async uploadPart(user: AuthUser, query: FileUploadPartQuery, bytes: Buffer) {
    requireInternal(user);
    const token = verifyUploadToken(query.token);
    this.assertOwner(token, user);
    await this.assertUploader(user, token);
    const totalParts = Math.ceil(token.s / FILE_UPLOAD_CHUNK_BYTES);
    if (query.part > totalParts) throw new BadRequestException(`[400] 조각 번호는 1~${totalParts}까지입니다.`);
    if (bytes.length > FILE_UPLOAD_CHUNK_BYTES) throw new PayloadTooLargeException(FILE_CHUNK_TOO_LARGE_MESSAGE);
    await this.requireStore().putRaw(`${token.p}/${query.part}`, bytes, 'application/octet-stream');
    return { receivedBytes: bytes.length };
  }

  /** 조각을 번호 순으로 모아 원본을 저장하고 파일 행을 만들며 변환 작업을 넣는다. 완료 재시도는 같은 행을 돌려준다. */
  async completeUpload(user: AuthUser, body: CompleteFileUploadBody) {
    requireInternal(user);
    const token = verifyUploadToken(body.uploadToken);
    this.assertOwner(token, user);
    await this.assertUploader(user, token);
    const store = this.requireStore();

    // 이미 완성한 업로드의 재시도다. 조각은 지워졌으므로 조립 전에 같은 저장소 키의 행을 먼저 찾는다.
    const done = await this.run(user, (db) => getFileByStorageKey(db, token.k));
    if (done) return fileDto.parse(done);

    const totalParts = Math.ceil(token.s / FILE_UPLOAD_CHUNK_BYTES);

    const chunks: Buffer[] = [];
    for (let part = 1; part <= totalParts; part++) {
      const chunk = await store.getStored(`${token.p}/${part}`); // putRaw로 저장된 조각은 바이트 그대로 읽는다(gzip 계층을 거치지 않는다)
      if (!chunk) throw new BadRequestException(`[400] 조각 ${part}/${totalParts}이 없습니다. 빠진 조각을 올리고 다시 완료하세요.`);
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== token.s) {
      await this.clearParts(store, token.p, totalParts);
      throw new BadRequestException(`[400] 올린 조각의 합(${bytes.length}바이트)이 신고한 크기(${token.s}바이트)와 다릅니다. 처음부터 다시 올리세요.`);
    }
    // 대용량 원본은 압축 없이 저장한다. gzip으로 저장하면 범위 다운로드가 불가능하기 때문이다(용량 절감보다 범위 읽기를 택했다).
    await store.putRaw(token.k, bytes, token.m || 'application/octet-stream');

    let created;
    try {
      // mapDbError를 거치지 않고 삽입해 동시 완성 경합(같은 storage_key UNIQUE 위반)을 구분한다.
      created = await withContext(this.pool, user, (db) => insertFile(db, { eventId: token.ev, itemId: token.i, name: token.n, mime: token.m || 'application/octet-stream', sizeBytes: token.s, storageKey: token.k, storageCompressed: false, uploadedBy: user.userId }));
      await this.queue.parseFile({ fileId: created.id, ctx: { workspaceId: user.workspaceId, userId: user.userId, role: user.role } });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        // 동시 완성: 먼저 끝난 요청이 만든 같은 키의 파일을 돌려준다. 원본 객체는 그쪽 것이므로 건드리지 않는다.
        const existing = await this.run(user, (db) => getFileByStorageKey(db, token.k));
        if (existing) return fileDto.parse(existing);
      }
      await store.delete(token.k).catch(() => undefined); // 고아 객체를 남기지 않는다
      if (created) await this.run(user, (db) => softDeleteFile(db, user.userId, created!.id)).catch(() => undefined);
      throw mapDbError(error);
    }
    await this.clearParts(store, token.p, totalParts);
    return fileDto.parse(created);
  }

  /** 업로드를 포기한다. 임시 조각만 지우고 완성된 원본은 만들지 않는다. */
  async abortUpload(user: AuthUser, query: FileUploadTokenQuery): Promise<void> {
    requireInternal(user);
    const token = verifyUploadToken(query.token);
    this.assertOwner(token, user);
    await this.assertUploader(user, token);
    const store = this.requireStore();
    const keys = await store.list(token.p);
    await Promise.all(keys.map((key) => store.delete(key).catch(() => undefined)));
  }

  private assertOwner(token: UploadToken, user: AuthUser): void {
    if (token.u !== user.userId) throw new ForbiddenException('[403] 업로드를 시작한 사용자만 이어 올리거나 완료할 수 있습니다.');
  }

  /** 업로드 시작 때와 같은 권한(PM·AM·Super Admin)을 이어 올리기·완성·중단 때도 다시 확인한다(시작 후 권한이 회수된 경우를 막는다). */
  private async assertUploader(user: AuthUser, token: UploadToken): Promise<void> {
    await this.run(user, async (db) => {
      if (!canEditWiki(await eventRole(db, token.ev))) throw new ForbiddenException('[403] 파일 업로드는 PM·AM만 할 수 있습니다.');
    });
  }

  private async clearParts(store: ObjectStore, prefix: string, totalParts: number): Promise<void> {
    await Promise.all(Array.from({ length: totalParts }, (_, i) => store.delete(`${prefix}/${i + 1}`).catch(() => undefined)));
  }

  async list(user: AuthUser, eventId: string, query: ListFilesQuery) {
    requireInternal(user);
    return (await this.run(user, (db) => listFiles(db, eventId, query))).map((f) => fileDto.parse(f));
  }

  /** 첨부 대상 항목 이동은 PM·AM만 한다. 같은 행사의 항목이어야 한다 (DB 트리거가 검사). */
  async move(user: AuthUser, id: string, body: MoveFileBody) {
    requireInternal(user);
    const row = await this.run(user, async (db) => {
      const file = assertFound(await getFile(db, id), '파일');
      if (!canEditWiki(await eventRole(db, file.eventId))) throw new ForbiddenException('[403] 파일 이동은 PM·AM만 할 수 있습니다.');
      if (body.itemId) assertFound(await getItem(db, body.itemId), '첨부 대상 항목');
      return assertFound(await moveFile(db, id, body.itemId), '파일');
    });
    return fileDto.parse(row);
  }

  async get(user: AuthUser, id: string) {
    requireInternal(user);
    return fileDto.parse(assertFound(await this.run(user, (db) => getFile(db, id)), '파일'));
  }

  /**
   * 원본 다운로드. 범위 요청이 없으면 통째로, 있으면 [start, end] 구간(한 번에 `DOWNLOAD_RANGE_BYTES` 이하)만 돌려준다.
   * 4MB를 넘는 원본은 Vercel 응답 상한(4.5MB) 때문에 범위 요청으로 나눠 받아야 한다.
   * 대용량 원본은 압축 없이 저장하므로 구간을 저장소에서 바로 읽고, gzip으로 저장된 예전 원본은 통째로 푼 뒤 자른다.
   */
  async download(
    user: AuthUser,
    id: string,
    range: { start: number; end: number } | null,
  ): Promise<{ name: string; mime: string; status: 200 | 206; total: number; start?: number; end?: number; bytes: Uint8Array }> {
    requireInternal(user);
    const file = assertFound(await this.run(user, (db) => getFile(db, id)), '파일');
    const name = file.name;
    const mime = file.mime || 'application/octet-stream';
    const store = this.requireStore();

    if (!range) {
      if (file.sizeBytes > MAX_FILE_BYTES) {
        throw new PayloadTooLargeException(`[413] ${MAX_FILE_MB}MB를 넘는 원본은 한 번에 받을 수 없습니다. 범위(Range) 요청으로 나눠 받으세요.`);
      }
      const bytes = assertFound(await store.get(file.storageKey), '원본 파일');
      return { name, mime, status: 200, total: bytes.length, bytes };
    }

    const total = file.sizeBytes;
    if (range.start < 0 || range.start >= total) throw new RangeNotSatisfiableException(total);
    const end = Math.min(range.end, total - 1);
    if (end - range.start + 1 > DOWNLOAD_RANGE_BYTES) {
      throw new PayloadTooLargeException(`[413] 한 번에 ${DOWNLOAD_RANGE_BYTES / 1024 / 1024}MB까지 받을 수 있습니다. 범위를 나눠 요청하세요.`);
    }
    if (file.storageCompressed) {
      // gzip으로 저장된 원본은 구간을 바로 읽을 수 없어 통째로 푼 뒤 자른다.
      const bytes = assertFound(await store.get(file.storageKey), '원본 파일');
      return { name, mime, status: 206, total, start: range.start, end, bytes: bytes.subarray(range.start, end + 1) };
    }
    // 압축 없이 저장된 원본은 구간을 저장 바이트 그대로 읽는다.
    const bytes = assertFound(await store.getStoredRange(file.storageKey, range.start, end), '원본 파일');
    return { name, mime, status: 206, total, start: range.start, end, bytes };
  }

  /** soft delete다. 변환 문서와 색인은 내리고 원본 객체는 보존 정책이 정해질 때까지 남긴다. */
  async remove(user: AuthUser, id: string): Promise<void> {
    requireInternal(user);
    await this.run(user, async (db) => {
      const file = assertFound(await getFile(db, id), '파일');
      if (!canEditWiki(await eventRole(db, file.eventId))) throw new ForbiddenException('[403] 파일 삭제는 PM·AM만 할 수 있습니다.');
      assertOk(await softDeleteFile(db, user.userId, id), '파일');
    });
  }
}
