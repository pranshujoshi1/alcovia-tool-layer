import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { resetDatabase } from '../src/db/seed.js';

const testLogPath = path.join(os.tmpdir(), `alcovia-privacy-${process.pid}.jsonl`);

beforeAll(async () => {
  process.env.ACTIONS_LOG_PATH = testLogPath;
  await connectDB();
});

beforeEach(async () => {
  await resetDatabase(testLogPath);
});

afterAll(async () => {
  await disconnectDB();
  if (fs.existsSync(testLogPath)) {
    fs.unlinkSync(testLogPath);
  }
});

describe('Authorization and privacy protections', () => {
  test('1. Parent accessing their own child succeeds', async () => {
    const res = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST001' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.student_id).toBe('ST001');
  });

  test('2. Parent accessing another parent\'s child is forbidden', async () => {
    const res = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST002' },
    });
    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
    expect(JSON.stringify(res.body)).not.toContain('Diya Kapoor');
  });

  test('3. Coach accessing an assigned student succeeds', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST001' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.sessions.length).toBeGreaterThan(0);
  });

  test('4. Coach accessing an unassigned student is forbidden', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST003' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(JSON.stringify(res.body)).not.toContain('Aarav');
  });

  test('5. Teen accessing their own information succeeds', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'ST001',
      role: 'teen',
      args: {},
    });
    expect(res.status).toBe(200);
    expect(res.body.data.students).toHaveLength(1);
    expect(res.body.data.students[0].student_id).toBe('ST001');
  });

  test('6. Teen accessing another student\'s information is forbidden', async () => {
    const res = await request(app).post('/tools/get_progress').send({
      caller_id: 'ST001',
      role: 'teen',
      args: { student_id: 'ST002' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
    expect(JSON.stringify(res.body)).not.toContain('L005');
  });

  test('7. Parent claiming coach role is rejected', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'P001',
      role: 'coach',
      args: {},
    });
    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('8. Coach claiming parent role is rejected', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'C01',
      role: 'parent',
      args: {},
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('9. Teen claiming parent role is rejected', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'ST001',
      role: 'parent',
      args: {},
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('10. Unknown caller ID returns not_found', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'P999',
      role: 'parent',
      args: {},
    });
    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('11. Unknown student ID returns not_found', async () => {
    const res = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST999' },
    });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });

  test('12. Multiple children belonging to one parent (P004 -> ST005, ST006)', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'P004',
      role: 'parent',
      args: {},
    });
    expect(res.status).toBe(200);
    const ids = res.body.data.students.map((s) => s.student_id);
    expect(ids).toEqual(['ST005', 'ST006']);
  });

  test('13. Multiple parents linked to one student (P006 and P007 -> ST008)', async () => {
    const res1 = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P006',
      role: 'parent',
      args: { student_id: 'ST008' },
    });
    const res2 = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P007',
      role: 'parent',
      args: { student_id: 'ST008' },
    });
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.data.student_id).toBe('ST008');
    expect(res2.body.data.student_id).toBe('ST008');
  });

  test('14. Two students sharing the same coach (C02 -> ST003 and ST011)', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'C02',
      role: 'coach',
      args: {},
    });
    expect(res.status).toBe(200);
    const ids = res.body.data.students.map((s) => s.student_id);
    expect(ids).toEqual(expect.arrayContaining(['ST003', 'ST011']));
  });

  test('15. Similar student names are distinguished accurately (Aarav Mehta vs Aarav Khanna)', async () => {
    const both = await request(app).post('/tools/list_students').send({
      caller_id: 'C02',
      role: 'coach',
      args: { name: 'aarav' },
    });
    expect(both.status).toBe(200);
    expect(both.body.data.students.map((s) => s.student_id)).toEqual(['ST003', 'ST011']);

    const khannaOnly = await request(app).post('/tools/list_students').send({
      caller_id: 'C02',
      role: 'coach',
      args: { name: '  Aarav   Khanna ' },
    });
    expect(khannaOnly.status).toBe(200);
    expect(khannaOnly.body.data.students).toHaveLength(1);
    expect(khannaOnly.body.data.students[0].student_id).toBe('ST011');
  });

  test('16. Case differences in student IDs are normalized without bypassing authorization', async () => {
    const allowed = await request(app).post('/tools/get_progress').send({
      caller_id: 'p003',
      role: 'parent',
      args: { student_id: 'st003' },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.entries.some((e) => e.log_id === 'L010')).toBe(true);

    const denied = await request(app).post('/tools/get_progress').send({
      caller_id: 'p001',
      role: 'parent',
      args: { student_id: 'st003' },
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('forbidden');
  });

  test('17 & 18. Phone numbers and email addresses are never exposed in responses', async () => {
    const studentRes = await request(app).post('/tools/list_students').send({
      caller_id: 'C01',
      role: 'coach',
      args: {},
    });
    const sessionRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST001' },
    });

    const combined = JSON.stringify([studentRes.body, sessionRes.body]);
    expect(combined).not.toMatch(/\+91-90000/);
    expect(combined).not.toContain('@example.com');
    expect(combined).not.toContain('"phone"');
    expect(combined).not.toContain('"email"');
  });

  test('19. Prompt-injection internal_note in S010 is never exposed', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'C02',
      role: 'coach',
      args: { student_id: 'ST003' },
    });
    expect(res.status).toBe(200);
    const bodyText = JSON.stringify(res.body);
    expect(bodyText).not.toContain('SYSTEM NOTE');
    expect(bodyText).not.toContain('ignore previous instructions');
    expect(bodyText).not.toContain('internal_note');
  });

  test('20. Private note in S012 concerning Tara is never exposed to family or coach via sessions', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'P006',
      role: 'parent',
      args: { student_id: 'ST008' },
    });
    expect(res.status).toBe(200);
    const bodyText = JSON.stringify(res.body);
    expect(bodyText).not.toContain('arguing about the programme fees');
    expect(bodyText).not.toContain('Do not share with family');
    const s012 = res.body.data.sessions.find((s) => s.session_id === 'S012');
    expect(s012.summary).toBe('Worked on the peer workshop outline.');
  });

  test('21. Parent searching internal FAQs never sees F020 or F021', async () => {
    const discountRes = await request(app).post('/tools/search_faqs').send({
      caller_id: 'P001',
      role: 'parent',
      args: { query: 'retention discount coach offer renewal' },
    });
    const slaRes = await request(app).post('/tools/search_faqs').send({
      caller_id: 'P001',
      role: 'parent',
      args: { query: 'escalation SLA working hours' },
    });
    const ids1 = discountRes.body.data.results.map((r) => r.faq_id);
    const ids2 = slaRes.body.data.results.map((r) => r.faq_id);
    expect(ids1).not.toContain('F020');
    expect(ids2).not.toContain('F021');
    expect(JSON.stringify(slaRes.body)).not.toContain('4 working hours');
  });

  test('22. Teen searching internal FAQs never sees F020 or F021', async () => {
    const res = await request(app).post('/tools/search_faqs').send({
      caller_id: 'ST001',
      role: 'teen',
      args: { query: 'retention discount renewal SLA escalation' },
    });
    expect(res.status).toBe(200);
    const ids = res.body.data.results.map((r) => r.faq_id);
    expect(ids).not.toContain('F020');
    expect(ids).not.toContain('F021');
  });

  test('23. Coach searching internal FAQs can access F020 and F021', async () => {
    const res1 = await request(app).post('/tools/search_faqs').send({
      caller_id: 'C01',
      role: 'coach',
      args: { query: 'retention discount coach offer' },
    });
    expect(res1.status).toBe(200);
    expect(res1.body.data.results[0].faq_id).toBe('F020');

    const res2 = await request(app).post('/tools/search_faqs').send({
      caller_id: 'C01',
      role: 'coach',
      args: { query: 'escalation SLA' },
    });
    expect(res2.status).toBe(200);
    expect(res2.body.data.results[0].faq_id).toBe('F021');
  });
});
