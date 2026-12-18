import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { SignJWT } from 'jose';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FILE_CHUNK_TOO_LARGE_MESSAGE, FILE_TOO_LARGE_MESSAGE, LARGE_FILE_TOO_LARGE_MESSAGE, MAX_FILE_BYTES } from '@miceplans/contracts';
import { connectTestAdmin, type TestAdmin } from '@miceplans/db/testing';
import { EMBEDDING_DIM, type Embedder } from '@miceplans/knowledge/embed';
import { storeFromEnv } from '@miceplans/storage';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { EMBEDDER } from '../src/tokens';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { pm: id(4011), member: id(4012), staff: id(4013), client: id(4014) };
const EVENT = id(4101);
const CO = id(4201);

let app: INestApplication;
let admin: TestAdmin;
const tokens: Record<string, string> = {};
const secret = () => new TextEncoder().encode(process.env.JWT_SECRET);
const sign = (sub: string, role: string) => new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).sign(secret());
const as = (user: keyof typeof U) => ({ Authorization: `Bearer ${tokens[user]}` });
const api = () => request(app.getHttpServer());

/** 질의에 '행사 장소'가 들어 있으면 축 0, 아니면 축 1을 가리키는 가짜 임베딩. */
const axisVector = (i: number) => Array.from({ length: EMBEDDING_DIM }, (_, k) => (k === i ? 1 : 0));
const fakeEmbedder: Embedder = async (texts) => texts.map((t) => axisVector(t.includes('어디서') ? 0 : 1));

const upload = (user: keyof typeof U, name: string, content: Buffer | string = '내용', eventId = EVENT) =>
  api().post(`/events/${eventId}/files`).set(as(user)).attach('file', Buffer.from(content), { filename: name, contentType: 'text/plain' });

beforeAll(async () => {
  admin = await connectTestAdmin(process.env.TEST_PG_ADMIN_URL!);
  for (const [name, uid] of Object.entries(U)) await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, $2, 'fl-' || $2 || '@x.test', $3)`, [uid, name, name === 'client' ? 'client' : 'staff']);
  await admin.query(`INSERT INTO clients (id, name) VALUES ($1, '파일 API 고객사')`, [CO]);
  await admin.query(`INSERT INTO events (id, client_id, name, start_date, end_date) VALUES ($1, $2, 'file-api-event', '2026-03-13', '2026-03-16')`, [EVENT, CO]);
  await admin.query(`INSERT INTO event_members VALUES ($1,$2,'pm'), ($1,$3,'member')`, [EVENT, U.pm, U.member]);
  for (const [name, uid] of Object.entries(U)) tokens[name] = await sign(uid, name === 'client' ? 'client' : 'staff');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(EMBEDDER).useValue(fakeEmbedder).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});
afterAll(async () => {
  await app.close();
  // 같은 클러스터를 쓰는 다른 spec의 개수 검증을 오염시키지 않도록 이 파일이 만든 데이터를 지운다.
  await admin.query(`DELETE FROM pgboss.job WHERE data->>'fileId' IN (SELECT id::text FROM event_files WHERE event_id = $1)`, [EVENT]);
  await admin.query(`DELETE FROM event_files WHERE event_id = $1`, [EVENT]);
  await admin.query(`DELETE FROM audit_log WHERE event_id = $1 OR actor_id = ANY($2)`, [EVENT, Object.values(U)]);
  await admin.query(`DELETE FROM knowledge_chunks WHERE event_id = $1`, [EVENT]);
  await admin.query(`DELETE FROM event_docs WHERE event_id = $1`, [EVENT]);
  await admin.query(`ALTER TABLE event_members DISABLE TRIGGER USER`); // 마지막 PM 삭제를 막는 트리거
  await admin.query(`DELETE FROM event_members WHERE event_id = $1`, [EVENT]);
  await admin.query(`ALTER TABLE event_members ENABLE TRIGGER USER`);
  await admin.query(`DELETE FROM events WHERE id = $1`, [EVENT]);
  await admin.query(`DELETE FROM clients WHERE id = $1`, [CO]);
  await admin.query(`DELETE FROM users WHERE id = ANY($1)`, [Object.values(U)]);
  await admin.end();
});

describe('파일 업로드 (명세 F-10)', () => {
  it('PM·AM이 올리면 pending 파일이 만들어지고 원본이 저장소에 있으며 변환 작업이 큐에 들어간다', async () => {
    const res = await upload('pm', '케이터링 견적서.txt', '케이터링 견적').expect(201);
    expect(res.body).toMatchObject({ name: '케이터링 견적서.txt', status: 'pending', docId: null, eventId: EVENT, uploadedBy: U.pm });
    const row = (await admin.query(`SELECT storage_key FROM event_files WHERE id = $1`, [res.body.id])).rows[0]!;
    expect(existsSync(join(process.env.FILES_DIR!, row.storage_key as string))).toBe(true);
    const jobs = (await admin.query(`SELECT data FROM pgboss.job WHERE name = 'parse-file' AND data->>'fileId' = $1`, [res.body.id])).rows;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.data).toMatchObject({ fileId: res.body.id, ctx: { userId: U.pm } });
  });

  it('멤버·스태프·Client는 올릴 수 없고 저장소에 아무것도 남기지 않는다', async () => {
    const before = (await admin.query(`SELECT count(*)::int AS n FROM event_files`)).rows[0]!.n;
    for (const user of ['member', 'staff', 'client'] as const) await upload(user, 'x.txt').expect(403);
    expect((await admin.query(`SELECT count(*)::int AS n FROM event_files`)).rows[0]!.n).toBe(before);
  });

  it('지원하지 않는 형식, 파일 없음, 상한 초과는 거부한다', async () => {
    await upload('pm', 'run.exe').expect(400);
    await upload('pm', '확장자없음').expect(400);
    await api().post(`/events/${EVENT}/files`).set(as('pm')).field('x', 'y').expect(400);
    const big = await upload('pm', 'big.txt', Buffer.alloc(MAX_FILE_BYTES + 1, 97)).expect(413);
    expect(big.body.message).toBe(FILE_TOO_LARGE_MESSAGE);
    expect(FILE_TOO_LARGE_MESSAGE).toBe('[413] 파일은 4MB를 넘을 수 없습니다.');
  });

  it('상한은 Vercel 함수 본문 상한(4.5MB)보다 작고 상한 크기의 파일은 받는다', async () => {
    expect(MAX_FILE_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_FILE_BYTES).toBeLessThan(4.5 * 1000 * 1000);
    await upload('pm', 'exact.txt', Buffer.alloc(MAX_FILE_BYTES, 97)).expect(201);
  });

  it('경로 구분자가 든 파일명은 안전하게 바꾼다', async () => {
    const res = await upload('pm', '../../etc/passwd.txt').expect(201);
    expect(res.body.name).not.toContain('/');
  });

  it('인증이 없으면 401이다', async () => {
    await api().post(`/events/${EVENT}/files`).attach('file', Buffer.from('x'), 'a.txt').expect(401);
  });
});

describe('파일 조회·다운로드·삭제', () => {
  let fileId: string;
  let docId: string;
  beforeAll(async () => {
    fileId = (await upload('pm', '공유 자료.txt', '공유할 본문').expect(201)).body.id;
    // worker가 하는 일을 흉내 낸다 (실제 변환은 apps/worker 테스트가 검증한다).
    docId = (await admin.query(`INSERT INTO event_docs (event_id, title, visibility, body_md) VALUES ($1, '공유 자료.txt', 'managers', '공유할 본문') RETURNING id`, [EVENT])).rows[0]!.id as string;
    await admin.query(`UPDATE event_files SET status = 'ready', doc_id = $2 WHERE id = $1`, [fileId, docId]);
  });

  it('변환 문서의 열람 범위를 따른다 (PM·AM 전용이면 멤버에게 보이지 않는다)', async () => {
    expect((await api().get(`/events/${EVENT}/files`).set(as('pm')).expect(200)).body.map((f: { id: string }) => f.id)).toContain(fileId);
    expect((await api().get(`/events/${EVENT}/files`).set(as('member')).expect(200)).body).toEqual([]);
    await api().get(`/files/${fileId}`).set(as('member')).expect(404);
    await admin.query(`UPDATE event_docs SET visibility = 'members' WHERE id = $1`, [docId]);
    expect((await api().get(`/files/${fileId}`).set(as('member')).expect(200)).body).toMatchObject({ status: 'ready', docId });
    await api().get(`/files/${fileId}`).set(as('staff')).expect(404);
  });

  it('Client는 목록·상세·다운로드 어디서도 접근할 수 없다', async () => {
    await api().get(`/events/${EVENT}/files`).set(as('client')).expect(403);
    await api().get(`/files/${fileId}`).set(as('client')).expect(403);
    await api().get(`/files/${fileId}/download`).set(as('client')).expect(403);
  });

  it('다운로드는 원본 바이트를 첨부 파일로 돌려준다', async () => {
    const res = await api().get(`/files/${fileId}/download`).set(as('member')).buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    expect((res.body as Buffer).toString('utf8')).toBe('공유할 본문');
    expect(res.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent('공유 자료.txt')}`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('상한 변경 전에 올린 4MB 초과 원본은 Vercel 응답 상한 대신 한국어 413으로 알린다', async () => {
    const key = `events/${EVENT}/legacy-big`;
    await storeFromEnv()!.put(key, Buffer.alloc(MAX_FILE_BYTES + 1, 97), 'text/plain');
    const legacy = (await admin.query(`INSERT INTO event_files (event_id, name, mime, size_bytes, storage_key, uploaded_by) VALUES ($1, 'legacy.txt', 'text/plain', $2, $3, $4) RETURNING id`, [EVENT, MAX_FILE_BYTES + 1, key, U.pm])).rows[0]!.id as string;
    const res = await api().get(`/files/${legacy}/download`).set(as('pm')).expect(413);
    expect(res.body.message).toContain('4MB를 넘는 원본');
  });

  it('삭제는 PM·AM만, soft delete로 변환 문서·색인을 내리고 감사 로그를 남긴다', async () => {
    await admin.query(`INSERT INTO knowledge_chunks (doc_id, event_id, chunk_index, content) VALUES ($1, $2, 0, '공유할 본문')`, [docId, EVENT]);
    await api().delete(`/files/${fileId}`).set(as('member')).expect(403);
    await api().delete(`/files/${fileId}`).set(as('pm')).expect(204);
    await api().get(`/files/${fileId}`).set(as('pm')).expect(404);
    expect((await admin.query(`SELECT 1 FROM knowledge_chunks WHERE doc_id = $1`, [docId])).rowCount).toBe(0);
    expect((await admin.query(`SELECT deleted_at FROM event_docs WHERE id = $1`, [docId])).rows[0]!.deleted_at).not.toBeNull();
    expect((await admin.query(`SELECT 1 FROM audit_log WHERE action = 'file.delete' AND event_id = $1`, [EVENT])).rowCount).toBe(1);
    await api().delete(`/files/${fileId}`).set(as('pm')).expect(404);
  });
});

describe('4MB 초과 청크 업로드와 범위 다운로드 (명세 F-10)', () => {
  const big = Buffer.alloc(MAX_FILE_BYTES + 12345, 97); // 4MB + 12345B (조각 2개)
  const startUpload = (user: keyof typeof U, body: object) => api().post(`/events/${EVENT}/files/uploads`).set(as(user)).send(body);
  const putPart = (user: keyof typeof U, token: string, part: number, buf: Buffer) =>
    api().put(`/files/uploads/part?token=${encodeURIComponent(token)}&part=${part}`).set(as(user)).set('content-type', 'application/octet-stream').send(buf);
  const complete = (user: keyof typeof U, token: string) => api().post('/files/uploads/complete').set(as(user)).send({ uploadToken: token });
  const abort = (user: keyof typeof U, token: string) => api().delete(`/files/uploads?token=${encodeURIComponent(token)}`).set(as(user));

  const chunkedUpload = async (user: keyof typeof U, name: string, buf: Buffer) => {
    const started = (await startUpload(user, { name, sizeBytes: buf.length }).expect(201)).body;
    const totalParts = Math.ceil(buf.length / started.chunkSizeBytes);
    for (let part = 1; part <= totalParts; part++) {
      await putPart(user, started.uploadToken, part, buf.subarray((part - 1) * started.chunkSizeBytes, Math.min(part * started.chunkSizeBytes, buf.length))).expect(200);
    }
    return (await complete(user, started.uploadToken).expect(201)).body as { id: string; sizeBytes: number };
  };

  it('PM이 조각으로 올려 완성하면 pending 파일이 만들어지고 원본이 압축 없이 저장되며 조각은 지워진다', async () => {
    const started = await startUpload('pm', { name: '대용량.txt', sizeBytes: big.length }).expect(201);
    expect(started.body).toMatchObject({ chunkSizeBytes: MAX_FILE_BYTES, maxFileBytes: 50 * 1024 * 1024 });
    const token = started.body.uploadToken;
    await putPart('pm', token, 1, big.subarray(0, MAX_FILE_BYTES)).expect(200);
    await putPart('pm', token, 2, big.subarray(MAX_FILE_BYTES)).expect(200);
    const done = await complete('pm', token).expect(201);
    expect(done.body).toMatchObject({ name: '대용량.txt', status: 'pending', sizeBytes: big.length, uploadedBy: U.pm });

    const row = (await admin.query(`SELECT storage_key FROM event_files WHERE id = $1`, [done.body.id])).rows[0]!;
    // 대용량 원본은 범위 다운로드를 위해 gzip 없이 그대로 저장된다.
    expect(readFileSync(join(process.env.FILES_DIR!, row.storage_key as string))).toEqual(big);
    expect(await storeFromEnv()!.list((row.storage_key as string).replace(/^events\/([^/]+)\//, "events/.parts/$1/"))).toEqual([]);
    expect((await admin.query(`SELECT 1 FROM pgboss.job WHERE name = 'parse-file' AND data->>'fileId' = $1`, [done.body.id])).rowCount).toBe(1);
  });

  it('완료 재시도는 같은 파일을 돌려주고 행을 두 개 만들지 않는다', async () => {
    const started = (await startUpload('pm', { name: '재시도.txt', sizeBytes: 11 }).expect(201)).body;
    await putPart('pm', started.uploadToken, 1, Buffer.from('hello world')).expect(200);
    const first = (await complete('pm', started.uploadToken).expect(201)).body;
    const second = (await complete('pm', started.uploadToken).expect(201)).body;
    expect(second.id).toBe(first.id);
    expect((await admin.query(`SELECT count(*)::int AS n FROM event_files WHERE id = $1`, [first.id])).rows[0]!.n).toBe(1);
  });

  it('멤버·스태프·Client는 시작할 수 없다', async () => {
    for (const user of ['member', 'staff', 'client'] as const) {
      await startUpload(user, { name: 'x.txt', sizeBytes: 5 }).expect(403);
    }
  });

  it('50MB 상한과 지원 형식을 시작 때 검사한다', async () => {
    const tooBig = await startUpload('pm', { name: 'big.txt', sizeBytes: 50 * 1024 * 1024 + 1 }).expect(413);
    expect(tooBig.body.message).toBe(LARGE_FILE_TOO_LARGE_MESSAGE);
    await startUpload('pm', { name: 'run.exe', sizeBytes: 5 }).expect(400);
    await startUpload('pm', { name: '확장자없음', sizeBytes: 5 }).expect(400);
  });

  it('다른 사용자는 조각을 이어 올리거나 완료·중단할 수 없고 위조 토큰은 거부한다', async () => {
    const started = (await startUpload('pm', { name: '소유.txt', sizeBytes: 5 }).expect(201)).body;
    await putPart('member', started.uploadToken, 1, Buffer.from('hello')).expect(403);
    await complete('member', started.uploadToken).expect(403);
    await abort('member', started.uploadToken).expect(403);
    await putPart('pm', 'forged.token.value', 1, Buffer.from('hello')).expect(400);
  });

  it('조각 크기와 번호를 검사한다', async () => {
    const started = (await startUpload('pm', { name: '검사.txt', sizeBytes: 10 }).expect(201)).body;
    const over = await putPart('pm', started.uploadToken, 1, Buffer.alloc(MAX_FILE_BYTES + 1, 97)).expect(413);
    expect(over.body.message).toBe(FILE_CHUNK_TOO_LARGE_MESSAGE);
    await putPart('pm', started.uploadToken, 2, Buffer.from('0123456789')).expect(400); // 이 파일의 조각은 1개뿐
  });

  it('빠진 조각이거나 합계가 신고 크기와 다를 때 완료를 거부한다', async () => {
    const missing = (await startUpload('pm', { name: '빠짐.txt', sizeBytes: big.length }).expect(201)).body;
    await putPart('pm', missing.uploadToken, 1, big.subarray(0, MAX_FILE_BYTES)).expect(200);
    const gap = await complete('pm', missing.uploadToken).expect(400);
    expect(gap.body.message).toContain('조각 2');

    const mismatch = (await startUpload('pm', { name: '불일치.txt', sizeBytes: big.length }).expect(201)).body;
    await putPart('pm', mismatch.uploadToken, 1, big.subarray(0, MAX_FILE_BYTES)).expect(200);
    await putPart('pm', mismatch.uploadToken, 2, big.subarray(MAX_FILE_BYTES, MAX_FILE_BYTES + 10)).expect(200);
    const wrong = await complete('pm', mismatch.uploadToken).expect(400);
    expect(wrong.body.message).toContain('신고한 크기');
  });

  it('중단하면 조각을 지우고 완료할 수 없다', async () => {
    const started = (await startUpload('pm', { name: '중단.txt', sizeBytes: 5 }).expect(201)).body;
    await putPart('pm', started.uploadToken, 1, Buffer.from('hello')).expect(200);
    await abort('pm', started.uploadToken).expect(204);
    await complete('pm', started.uploadToken).expect(400);
  });

  it('대용량 원본은 범위 요청으로 나눠 받고 범위 밖·초과는 거부한다', async () => {
    const file = await chunkedUpload('pm', '범위.txt', big);
    const get = (range: string | undefined) =>
      api().get(`/files/${file.id}/download`).set(as('pm')).set(range ? { range } : {}).buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => { const body = Buffer.concat(chunks); cb(null, (r.headers['content-type'] ?? '').includes('json') ? JSON.parse(body.toString('utf8')) : body); }); });

    const whole = await get(undefined).expect(413);
    expect(whole.body.message).toContain('범위(Range)');

    const first = await get(`bytes=0-${MAX_FILE_BYTES - 1}`).expect(206);
    expect(first.headers['content-range']).toBe(`bytes 0-${MAX_FILE_BYTES - 1}/${big.length}`);
    expect(first.headers['accept-ranges']).toBe('bytes');
    expect(first.body as Buffer).toEqual(big.subarray(0, MAX_FILE_BYTES));

    const rest = await get(`bytes=${MAX_FILE_BYTES}-${big.length - 1}`).expect(206);
    expect(rest.body as Buffer).toEqual(big.subarray(MAX_FILE_BYTES));
    expect(Buffer.concat([first.body as Buffer, rest.body as Buffer])).toEqual(big);

    await get(`bytes=0-${MAX_FILE_BYTES}`).expect(413); // 4MB를 넘는 범위
    const beyond = await get(`bytes=${big.length}-`).expect(416); // 파일 크기를 벗어난 시작
    expect(beyond.headers['content-range']).toBe(`bytes */${big.length}`); // RFC 7233
  });

  it('gzip 매직으로 시작하는 원본도 청크 업로드와 범위 다운로드가 바이트 그대로 유지한다', async () => {
    // gzip 데이터를 지원 형식 이름으로 바꿔 올리는 경우: 저장·조립·다운로드 모두 바이트 그대로여야 한다.
    const content = gzipSync(Buffer.from('압축 파일 내용'));
    expect(content[0]).toBe(0x1f);
    expect(content[1]).toBe(0x8b);
    const file = await chunkedUpload('pm', '압축.txt', content);
    const row = (await admin.query(`SELECT storage_key FROM event_files WHERE id = $1`, [file.id])).rows[0]!;
    expect(readFileSync(join(process.env.FILES_DIR!, row.storage_key as string))).toEqual(content);
    const res = await api().get(`/files/${file.id}/download`).set(as('pm')).set('range', `bytes=0-${content.length - 1}`).buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(206);
    expect(res.body as Buffer).toEqual(content);
  });

  it('동시 완성 요청은 하나의 파일만 남기고 원본 객체를 지우지 않는다', async () => {
    const started = (await startUpload('pm', { name: '동시.txt', sizeBytes: 11 }).expect(201)).body;
    await putPart('pm', started.uploadToken, 1, Buffer.from('hello world')).expect(200);
    const [a, b] = await Promise.all([complete('pm', started.uploadToken), complete('pm', started.uploadToken)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    expect((await admin.query(`SELECT count(*)::int AS n FROM event_files WHERE id = $1`, [a.body.id])).rows[0]!.n).toBe(1);
    const row = (await admin.query(`SELECT storage_key FROM event_files WHERE id = $1`, [a.body.id])).rows[0]!;
    expect(readFileSync(join(process.env.FILES_DIR!, row.storage_key as string))).toEqual(Buffer.from('hello world'));
  });

  it('만료된 진행 토큰은 거부한다', async () => {
    const body = Buffer.from(JSON.stringify({ k: `events/${EVENT}/expired`, p: `events/.parts/${EVENT}/expired`, ev: EVENT, n: '만료.txt', m: '', s: 5, i: null, u: U.pm, x: Date.now() - 1000 })).toString('base64url');
    const token = `${body}.${createHmac('sha256', process.env.JWT_SECRET!).update(body).digest('base64url')}`;
    await putPart('pm', token, 1, Buffer.from('hello')).expect(400);
    await complete('pm', token).expect(400);
  });

  it('gzip으로 저장된 작은 파일도 범위 요청으로 받을 수 있다', async () => {
    const file = (await upload('pm', '작은.txt', '공유할 본문').expect(201)).body;
    const res = await api().get(`/files/${file.id}/download`).set(as('pm')).set("range", "bytes=0-2").buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(206);
    expect(res.headers['content-range']).toBe('bytes 0-2/16');
    expect((res.body as Buffer).toString('utf8')).toBe("공");
  });
});

describe.skipIf(!process.env.TEST_PG_EXTERNAL_URL)('dense 검색 병합 (pgvector 서버 필요)', () => {
  it('어휘가 겹치지 않아도 의미가 가까운 문서를 찾고, 권한 밖 문서는 제외한다', async () => {
    const make = async (title: string, visibility: string, content: string, axis: number) => {
      const docId = (await admin.query(`INSERT INTO event_docs (event_id, title, visibility, body_md) VALUES ($1, $2, $3, $4) RETURNING id`, [EVENT, title, visibility, content])).rows[0]!.id as string;
      const chunkId = (await admin.query(`INSERT INTO knowledge_chunks (doc_id, event_id, chunk_index, content) VALUES ($1, $2, 0, $3) RETURNING id`, [docId, EVENT, content])).rows[0]!.id as string;
      await admin.query(`UPDATE knowledge_chunks SET embedding = $2::vector WHERE id = $1`, [chunkId, `[${axisVector(axis).join(',')}]`]);
      return docId;
    };
    const venue = await make('개최 위치 안내', 'members', '코엑스 3층 그랜드볼룸에서 열린다.', 0);
    const secretDoc = await make('비공개 위치 메모', 'managers', '대관 계약 세부 조건.', 0);
    await make('무관한 문서', 'members', '케이터링 메뉴 목록.', 1);

    const pm = (await api().get('/search').query({ q: '행사 어디서 해요', eventId: EVENT }).set(as('pm')).expect(200)).body as { docId: string }[];
    expect(pm.map((h) => h.docId)).toEqual(expect.arrayContaining([venue, secretDoc]));
    expect(pm.map((h) => h.docId)).not.toContain(undefined);

    const member = (await api().get('/search').query({ q: '행사 어디서 해요', eventId: EVENT }).set(as('member')).expect(200)).body as { docId: string }[];
    expect(member.map((h) => h.docId)).toContain(venue);
    expect(member.map((h) => h.docId)).not.toContain(secretDoc);
    await api().get('/search').query({ q: '행사 어디서 해요' }).set(as('client')).expect(403);
  });
});

describe('항목 첨부와 이동 (F-04)', () => {
  const OTHER = id(4102);

  afterAll(async () => {
    // 이 describe가 만든 항목과 다른 행사 데이터를 정리한다 (파일 수준 afterAll은 항목을 지우지 않아 FK로 실패한다).
    for (const eventId of [EVENT, OTHER]) {
      await admin.query(`DELETE FROM pgboss.job WHERE data->>'fileId' IN (SELECT id::text FROM event_files WHERE event_id = $1)`, [eventId]);
      await admin.query(`DELETE FROM event_files WHERE event_id = $1`, [eventId]);
      await admin.query(`DELETE FROM event_items WHERE event_id = $1`, [eventId]);
    }
    await admin.query(`ALTER TABLE event_members DISABLE TRIGGER USER`); // 마지막 PM 삭제를 막는 트리거
    await admin.query(`DELETE FROM event_members WHERE event_id = $1`, [OTHER]);
    await admin.query(`ALTER TABLE event_members ENABLE TRIGGER USER`);
    await admin.query(`DELETE FROM events WHERE id = $1`, [OTHER]);
  });

  it('업로드 때 항목에 첨부하고 itemId로 필터링한다', async () => {
    const item = (await api().post(`/events/${EVENT}/items`).set(as('pm')).send({ kind: 'program', title: '첨부 프로그램' }).expect(201)).body.id;
    const res = await upload('pm', '항목 첨부.txt', '본문').field('itemId', item).expect(201);
    expect(res.body).toMatchObject({ itemId: item, status: 'pending' });
    const filtered = await api().get(`/events/${EVENT}/files?itemId=${item}`).set(as('pm')).expect(200);
    expect(filtered.body.map((f: { id: string }) => f.id)).toEqual([res.body.id]);
  });

  it('다른 행사의 항목에는 첨부할 수 없다', async () => {
    await admin.query(`INSERT INTO events (id, client_id, name, start_date, end_date) VALUES ($1, $2, 'other', '2026-04-01', '2026-04-02')`, [OTHER, CO]);
    await admin.query(`INSERT INTO event_members VALUES ($1, $2, 'pm')`, [OTHER, U.pm]);
    const otherItem = (await api().post(`/events/${OTHER}/items`).set(as('pm')).send({ kind: 'program', title: '타 행사' }).expect(201)).body.id;
    await upload('pm', 'x.txt', 'x').field('itemId', otherItem).expect(409);
  });

  it('이동은 PM·AM만 하고 같은 행사의 항목으로만 가능하다', async () => {
    const item = (await api().post(`/events/${EVENT}/items`).set(as('pm')).send({ kind: 'program', title: '이동 대상' }).expect(201)).body.id;
    const otherItem = (await api().get(`/events/${OTHER}/items`).set(as('pm')).expect(200)).body[0].id;
    const res = await upload('pm', '이동.txt', '본문').expect(201);
    const fileId = res.body.id;
    // member에게 보이는 파일로 만들어 권한 검사 지점까지 도달하게 한다.
    const doc = (await admin.query(`INSERT INTO event_docs (event_id, title, visibility, body_md) VALUES ($1, '이동.txt', 'members', '본문') RETURNING id`, [EVENT])).rows[0]!.id;
    await admin.query(`UPDATE event_files SET status = 'ready', doc_id = $2 WHERE id = $1`, [fileId, doc]);

    await api().patch(`/files/${fileId}`).set(as('member')).send({ itemId: item }).expect(403);
    await api().patch(`/files/${fileId}`).set(as('pm')).send({ itemId: otherItem }).expect(409);
    await api().patch(`/files/${fileId}`).set(as('pm')).send({ itemId: id(4999) }).expect(404);
    await api().patch(`/files/${fileId}`).set(as('pm')).send({ itemId: item }).expect(200).expect((r) => expect(r.body.itemId).toBe(item));
    const root = await api().patch(`/files/${fileId}`).set(as('pm')).send({ itemId: null }).expect(200);
    expect(root.body.itemId).toBeNull();
  });
});
