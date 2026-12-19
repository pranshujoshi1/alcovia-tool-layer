import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import { countMonthlyReschedules, readActionLogs } from '../src/core/actionLog.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { resetDatabase, seedDatabase } from '../src/db/seed.js';

const testLogPath = path.join(os.tmpdir(), `alcovia-persistence-${process.pid}.jsonl`);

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

describe('Persistence, action log replay, and reset tests', () => {
  test('1, 2 & 3. Successful reschedule and monthly limit survive DB restart via action replay', async () => {
    // Perform 2 reschedules
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-27T17:30:00+05:30' },
    });
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });

    // Simulate full DB restart (disconnect, reconnect new memory DB, seed with replay)
    await disconnectDB();
    await connectDB();
    await seedDatabase({ force: true, replayActions: true, logPath: testLogPath });

    // Rescheduled time persisted
    const sessRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'P014',
      role: 'parent',
      args: { student_id: 'ST014', status: 'upcoming' },
    });
    const s005 = sessRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-28T17:30:00+05:30');

    // Monthly limit count remains 2, so 3rd succeeds and 4th fails
    expect(countMonthlyReschedules('ST014', '2026-12', testLogPath)).toBe(2);

    const third = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-24T11:00:00+05:30' },
    });
    expect(third.status).toBe(200);

    const fourth = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-25T11:00:00+05:30' },
    });
    expect(fourth.status).toBe(400);
  });

  test('4 & 5. Escalation and feedback history remain in the action log across restart', async () => {
    await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P009',
      role: 'parent',
      args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Evening slot requested' },
    });
    await request(app).post('/tools/log_feedback').send({
      caller_id: 'ST010',
      role: 'teen',
      args: { student_id: 'ST010', text: 'Workshop moved too fast.' },
    });

    await disconnectDB();
    await connectDB();
    await seedDatabase({ force: true, replayActions: true, logPath: testLogPath });

    const logs = readActionLogs(testLogPath);
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => l.action_type)).toEqual(['escalate_to_coach', 'log_feedback']);
  });

  test('6 & 7. Reset clears all logged actions and restores original session values', async () => {
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P009',
      role: 'parent',
      args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Evening slot' },
    });
    await request(app).post('/tools/log_feedback').send({
      caller_id: 'ST010',
      role: 'teen',
      args: { student_id: 'ST010', text: 'Great session.' },
    });

    const resetRes = await request(app).post('/reset');
    expect(resetRes.status).toBe(200);
    expect(readActionLogs(testLogPath)).toHaveLength(0);

    const sessRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'P014',
      role: 'parent',
      args: { student_id: 'ST014' },
    });
    const s005 = sessRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-29T16:30:00+05:30');
  });

  test('8. Repeated initialization does not duplicate actions in action log', async () => {
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });

    await seedDatabase({ force: false, replayActions: true, logPath: testLogPath });
    await seedDatabase({ force: true, replayActions: true, logPath: testLogPath });

    expect(readActionLogs(testLogPath)).toHaveLength(1);
  });

  test('9. Malformed log entries do not corrupt valid historical records', async () => {
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });

    // Inject malformed JSON line and incomplete object line
    fs.appendFileSync(testLogPath, '{corrupt json line\n{"incomplete": true}\n', 'utf8');

    await disconnectDB();
    await connectDB();
    await seedDatabase({ force: true, replayActions: true, logPath: testLogPath });

    const validLogs = readActionLogs(testLogPath);
    expect(validLogs).toHaveLength(1);
    expect(validLogs[0].resource_id).toBe('S005');

    const sessRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'P014',
      role: 'parent',
      args: { student_id: 'ST014' },
    });
    expect(sessRes.body.data.sessions.find((s) => s.session_id === 'S005').start).toBe(
      '2026-12-28T17:30:00+05:30'
    );
  });
});
