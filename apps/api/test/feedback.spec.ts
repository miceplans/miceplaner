import 'reflect-metadata';
import { SignJWT } from 'jose';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { connectTestAdmin, type TestAdmin } from '@miceplans/db/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { HiworksService } from '../src/auth/hiworks';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = { a: id(9401), b: id(9402), client: id(9403), admin: id(9404) };
const EVENT = id(9411);
let app: INestApplication;
let admin: TestAdmin;
const tokens: Record<string, string> = {};
const sign = (sub: string, role: string) =>
  new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).sign(new TextEncoder().encode(process.env.JWT_SECRET));
const as = (user: keyof typeof U) => ({ Authorization: `Bearer ${tokens[user]}` });
const api = () => request(app.getHttpServer());

beforeAll(async () => {
  admin = await connectTestAdmin(process.env.TEST_PG_ADMIN_URL!);
  for (const [name, uid] of Object.entries(U)) {
    const role = name === 'admin' ? 'super_admin' : name === 'client' ? 'client' : 'staff';
    await admin.query(`INSERT INTO users (id, name, email, role) VALUES ($1, $2, $3, $4)`, [uid, `의견-${name}`, `${name}@feedback.test`, role]);
    tokens[name] = await sign(uid, role);
  }
  await admin.query(`INSERT INTO clients (id, name) VALUES ($1, '의견 고객사')`, [id(9421)]);
  await admin.query(`INSERT INTO events (id, client_id, name, start_date, end_date) VALUES ($1, $2, '의견 행사', '2029-01-01', '2029-01-02')`, [EVENT, id(9421)]);
  await admin.query(`INSERT INTO event_members VALUES ($1, $2, 'pm')`, [EVENT, U.a]);
  const hiworks = { findMember: async () => undefined };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(HiworksService).useValue(hiworks).compile();
  app = moduleRef.createNestApplication();
  await app.init();
}, 120_000);
afterAll(async () => { await app.close(); await admin.end(); });

it('업무를 취소하려면 사유가 필요하고 다른 상태로 바꾸면 사유가 지워진다', async () => {
  const program = await api().post(`/events/${EVENT}/items`).set(as('a')).send({ kind: 'program', title: '개막' }).expect(201);
  const task = await api().post(`/events/${EVENT}/items`).set(as('a')).send({ kind: 'task', parentId: program.body.id, title: '현수막' }).expect(201);
  expect(task.body.cancelReason).toBe('');
  const url = `/items/${task.body.id}`;
  await api().patch(url).set(as('a')).send({ status: '취소' }).expect(400);
  await api().patch(url).set(as('a')).send({ status: '취소', cancelReason: '   ' }).expect(400);
  const cancelled = await api().patch(url).set(as('a')).send({ status: '취소', cancelReason: ' 예산 축소 ' }).expect(200);
  expect(cancelled.body).toMatchObject({ status: '취소', cancelReason: '예산 축소' });
  const back = await api().patch(url).set(as('a')).send({ status: '진행 중' }).expect(200);
  expect(back.body.cancelReason).toBe('');
});

describe('행사 없는 할 일 API', () => {
  it('만든 사람·담당자·그 밖의 직원 권한을 나눈다', async () => {
    await api().get('/general-tasks').set(as('client')).expect(403);
    const { body: task } = await api().post('/general-tasks').set(as('a')).send({ title: '제안서', assigneeId: U.b }).expect(201);
    const url = `/general-tasks/${task.id}`;
    await api().patch(url).set(as('b')).send({ title: '바꿈' }).expect(403);
    await api().patch(url).set(as('a')).send({ status: '완료' }).expect(403);
    await api().patch(url).set(as('b')).send({ status: '취소' }).expect(400);
    await api().patch(url).set(as('b')).send({ status: '진행 중' }).expect(200);
    await api().patch(url).set(as('a')).send({ dueOn: '2029-02-01' }).expect(400);
    const conflict = await api().patch(url).set(as('a')).send({ dueOn: '2029-02-01', expectedVersion: 1 }).expect(409);
    expect(conflict.body).toMatchObject({ code: 'VERSION_CONFLICT', currentVersion: 2 });
    await api().patch(url).set(as('admin')).send({ title: '제안서 2차', dueOn: '2029-02-01', expectedVersion: 2 }).expect(200);
    await api().delete(url).set(as('b')).expect(403);
    await api().delete(url).set(as('a')).expect(200);
    await api().delete(url).set(as('a')).expect(404);
  });
});

it('휴무계는 바로 승인되고 Super Admin만 반려한다', async () => {
  await api().post('/leave').set(as('a')).send({ kind: 'full', startDate: '2029-03-05', endDate: '2029-03-06', reason: '휴식' }).expect(201);
  const [slip] = (await api().get('/leave/slips').set(as('admin')).expect(200)).body.filter((s: { userId: string }) => s.userId === U.a);
  expect(slip).toMatchObject({ status: 'approved', days: 2 });
  expect((await api().get('/leave/slips').set(as('b')).expect(200)).body).toEqual([]);
  await api().post(`/leave/slips/${slip.id}/reject`).set(as('b')).expect(403);
  await api().post(`/leave/slips/${slip.id}/reject`).set(as('admin')).expect(201).expect((r) => expect(r.body).toMatchObject({ id: slip.id, status: 'rejected', days: 2 }));
  await api().post(`/leave/slips/${slip.id}/reject`).set(as('admin')).expect(404);
  expect((await api().get('/leave/slips').set(as('a')).expect(200)).body).toMatchObject([{ id: slip.id, status: 'rejected' }]);
  expect((await api().get('/leave?year=2029&month=3').set(as('b')).expect(200)).body).toEqual([]);
  const notes = (await api().get('/notifications').set(as('a')).expect(200)).body;
  expect(notes[0]).toMatchObject({ kind: 'leave_rejected' });
});

it('주말 근무자를 직원 모두에게 보여 준다', async () => {
  await api().put('/leave/weekend-work').set(as('a')).send({ date: '2029-03-03', worked: true }).expect(200);
  expect((await api().get('/leave/weekend-workers?year=2029&month=3').set(as('b')).expect(200)).body).toEqual([{ userId: U.a, date: '2029-03-03' }]);
  await api().get('/leave/weekend-workers?year=2029&month=3').set(as('client')).expect(403);
});

it('회사 바로가기는 직원이 보고 Super Admin만 고친다', async () => {
  const list = (await api().get('/company-links').set(as('b')).expect(200)).body;
  const blog = list.find((l: { label: string }) => l.label === '블로그');
  const body = { category: blog.category, label: blog.label, url: 'https://example.com/blog' };
  await api().put(`/company-links/${blog.id}`).set(as('b')).send(body).expect(403);
  await api().put(`/company-links/${blog.id}`).set(as('admin')).send({ ...body, url: 'javascript:alert(1)' }).expect(400);
  await api().put(`/company-links/${blog.id}`).set(as('admin')).send(body).expect(200).expect((r) => expect(r.body.url).toBe(body.url));
  await api().get('/company-links').set(as('client')).expect(403);
});
