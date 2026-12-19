import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import app from '../src/app.js';
import { getNow, normalizeDate, parseDate } from '../src/core/time.js';
import {
  cleanFaqs,
  cleanLogs,
  cleanSessions,
  cleanStudents,
} from '../src/db/clean.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { Session } from '../src/db/models.js';
import { resetDatabase } from '../src/db/seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const readRaw = (file) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));

const testLogPath = path.join(os.tmpdir(), `alcovia-quality-${process.pid}.jsonl`);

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

describe('Data quality and normalization checks', () => {
  test('1 & 2. UTC (S007, S008) and IST timestamps parse to exact instants in IST', () => {
    const cleaned = cleanSessions(readRaw('sessions.json'));
    const s007 = cleaned.find((s) => s.session_id === 'S007');
    const s008 = cleaned.find((s) => s.session_id === 'S008');
    const s001 = cleaned.find((s) => s.session_id === 'S001');

    expect(s007.start).toBe('2026-12-21T11:30:00+05:30');
    expect(s008.start).toBe('2026-12-20T18:00:00+05:30');
    expect(s001.start).toBe('2026-12-22T18:00:00+05:30');
    expect(s007.start_at.toISOString()).toBe('2026-12-21T06:00:00.000Z');
  });

  test('3. S007 is classified as upcoming relative to meta.now', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST007',
      role: 'teen',
      args: { student_id: 'ST007', status: 'upcoming' },
    });
    expect(res.status).toBe(200);
    const ids = res.body.data.sessions.map((s) => s.session_id);
    expect(ids).toContain('S007');
    const s007 = res.body.data.sessions.find((s) => s.session_id === 'S007');
    expect(s007.start).toBe('2026-12-21T11:30:00+05:30');
    expect(getNow().toISOString()).toBe('2026-12-21T04:30:00.000Z');
  });

  test('4. S006 past scheduled session exposes effective status completed while preserving DB status', async () => {
    const stored = await Session.findOne({ session_id: 'S006' }).lean();
    expect(stored.status).toBe('scheduled');

    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST002',
      role: 'teen',
      args: { student_id: 'ST002', status: 'past' },
    });
    expect(res.status).toBe(200);
    const s006 = res.body.data.sessions.find((s) => s.session_id === 'S006');
    expect(s006).toBeDefined();
    expect(s006.status).toBe('completed');
    expect(s006.summary).toBe('Worked on talk structure.');
  });

  test('5. S009 cancelled future session is excluded from upcoming, included when status omitted', async () => {
    const upcomingRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST004',
      role: 'teen',
      args: { student_id: 'ST004', status: 'upcoming' },
    });
    expect(upcomingRes.body.data.sessions.map((s) => s.session_id)).not.toContain('S009');

    const allRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST004',
      role: 'teen',
      args: { student_id: 'ST004' },
    });
    const s009 = allRes.body.data.sessions.find((s) => s.session_id === 'S009');
    expect(s009).toBeDefined();
    expect(s009.status).toBe('cancelled');
  });

  test('6. Duplicate S057 is deduplicated to a single stored session', async () => {
    const count = await Session.countDocuments({ session_id: 'S057' });
    expect(count).toBe(1);
    const total = await Session.countDocuments();
    expect(total).toBe(68);
  });

  test('7. DD/MM/YYYY dates in L006, L023, L042 are converted to YYYY-MM-DD', () => {
    const cleaned = cleanLogs(readRaw('progress_logs.json'));
    expect(cleaned.find((l) => l.log_id === 'L006').date).toBe('2026-12-17');
    expect(cleaned.find((l) => l.log_id === 'L023').date).toBe('2026-12-07');
    expect(cleaned.find((l) => l.log_id === 'L042').date).toBe('2026-11-09');
  });

  test('8. Lowercase student ID st003 in L010 is normalized to ST003', () => {
    const cleaned = cleanLogs(readRaw('progress_logs.json'));
    expect(cleaned.find((l) => l.log_id === 'L010').student_id).toBe('ST003');
  });

  test('9 & 10. Whitespace and casing in ST011 name normalized without confusing ST003', () => {
    const cleaned = cleanStudents(readRaw('students.json'));
    expect(cleaned.find((s) => s.student_id === 'ST011').name).toBe('Aarav Khanna');
    expect(cleaned.find((s) => s.student_id === 'ST003').name).toBe('Aarav Mehta');
  });

  test('11. Missing roadmap for ST015 returns not_found without fabricating data', async () => {
    const res = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'ST015',
      role: 'teen',
      args: { student_id: 'ST015' },
    });
    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('not_found');
  });

  test('12. L057 vs ST002 roadmap discrepancy preserves both records and surfaces warning', async () => {
    const roadmapRes = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P002',
      role: 'parent',
      args: { student_id: 'ST002' },
    });
    expect(roadmapRes.status).toBe(200);
    const prototypeMilestone = roadmapRes.body.data.goals
      .flatMap((g) => g.milestones)
      .find((m) => m.milestone_id === 'ST002-G1-M2');
    expect(prototypeMilestone.status).toBe('done');
    expect(Array.isArray(roadmapRes.body.data.warnings)).toBe(true);
    expect(roadmapRes.body.data.warnings[0]).toContain('L057');

    const progressRes = await request(app).post('/tools/get_progress').send({
      caller_id: 'P002',
      role: 'parent',
      args: { student_id: 'ST002' },
    });
    expect(progressRes.status).toBe(200);
    const l057 = progressRes.body.data.entries.find((e) => e.log_id === 'L057');
    expect(l057.text).toContain('still pending');
    expect(Array.isArray(progressRes.body.data.warnings)).toBe(true);
  });

  test('13 & 14. Authoritative FAQs F017 and F018 supersede F002 and F003', () => {
    const cleaned = cleanFaqs(readRaw('faqs.json'));
    const ids = cleaned.map((f) => f.faq_id);
    expect(ids).toContain('F017');
    expect(ids).toContain('F018');
    expect(ids).not.toContain('F002');
    expect(ids).not.toContain('F003');
  });

  test('15 & 16. Winter-break policy FAQ F016 is returned and S068 is preserved', async () => {
    const faqRes = await request(app).post('/tools/search_faqs').send({
      caller_id: 'ST015',
      role: 'teen',
      args: { query: 'winter break' },
    });
    expect(faqRes.status).toBe(200);
    expect(faqRes.body.data.results[0].faq_id).toBe('F016');

    const sessRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST015',
      role: 'teen',
      args: { student_id: 'ST015' },
    });
    expect(sessRes.status).toBe(200);
    const s068 = sessRes.body.data.sessions.find((s) => s.session_id === 'S068');
    expect(s068).toBeDefined();
    expect(s068.start).toBe('2027-01-03T18:30:00+05:30');
  });

  test('17. Invalid dates and ambiguous formats are rejected', () => {
    expect(() => normalizeDate('Dec 17')).toThrow();
    expect(() => normalizeDate('2026-02-30')).toThrow();
    expect(() => normalizeDate('31/02/2026')).toThrow();
    expect(() => parseDate('not-a-timestamp')).toThrow();
    expect(() => parseDate('2026-12-28T17:30:00')).toThrow();
  });

  test('18. Missing optional fields are handled cleanly (S011 null summary)', async () => {
    const res = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST009',
      role: 'teen',
      args: { student_id: 'ST009' },
    });
    expect(res.status).toBe(200);
    const s011 = res.body.data.sessions.find((s) => s.session_id === 'S011');
    expect(s011.summary).toBeNull();
  });

  test('19. Normalization is deterministic and idempotent', () => {
    const rawStudents = readRaw('students.json');
    const first = cleanStudents(rawStudents);
    const second = cleanStudents(first);
    expect(second).toEqual(first);

    const rawFaqs = readRaw('faqs.json');
    expect(cleanFaqs(cleanFaqs(rawFaqs))).toEqual(cleanFaqs(rawFaqs));
  });

  test('20. Original JSON files on disk remain unchanged', () => {
    const rawSessions = readRaw('sessions.json');
    const rawLogs = readRaw('progress_logs.json');
    const rawStudents = readRaw('students.json');

    expect(rawSessions).toHaveLength(69);
    expect(rawSessions.filter((s) => s.session_id === 'S057')).toHaveLength(2);
    expect(rawSessions.find((s) => s.session_id === 'S006').status).toBe('scheduled');
    expect(rawLogs.find((l) => l.log_id === 'L010').student_id).toBe('st003');
    expect(rawLogs.find((l) => l.log_id === 'L042').date).toBe('09/11/2026');
    expect(rawStudents.find((s) => s.student_id === 'ST011').name).toBe(' aarav khanna');
  });
});
