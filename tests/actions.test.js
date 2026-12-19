import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import { appendActionLog, readActionLogs } from '../src/core/actionLog.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { Coach, Session, Student } from '../src/db/models.js';
import { resetDatabase } from '../src/db/seed.js';

const testLogPath = path.join(os.tmpdir(), `alcovia-actions-${process.pid}.jsonl`);

beforeAll(async () => {
  process.env.ACTIONS_LOG_PATH = testLogPath;
  await connectDB();
});

beforeEach(async () => {
  await resetDatabase(testLogPath);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await disconnectDB();
  if (fs.existsSync(testLogPath)) {
    fs.unlinkSync(testLogPath);
  }
});

describe('Reschedule session action tests', () => {
  test('1. Valid reschedule succeeds and returns updated session', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.session.start).toBe('2026-12-28T17:30:00+05:30');
  });

  test('2. Nonexistent session returns not_found', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S999', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });

  test('3. Unauthorized parent cannot reschedule another child\'s session (even with missing timezone)', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P001',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('4. Unauthorized coach cannot reschedule unassigned student\'s session', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'C01',
      role: 'coach',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('5. Wrong student cannot reschedule another student\'s session', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'ST001',
      role: 'teen',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  test('6. Cancelled session (S009) cannot be rescheduled', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P005',
      role: 'parent',
      args: { session_id: 'S009', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('7. Completed session (S010) cannot be rescheduled', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P003',
      role: 'parent',
      args: { session_id: 'S010', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('8. Past session still marked scheduled (S006) cannot be rescheduled', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P002',
      role: 'parent',
      args: { session_id: 'S006', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('9. Less than 12 hours\' notice (S007 at 11:30 vs now 10:00) is rejected', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P008',
      role: 'parent',
      args: { session_id: 'S007', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('10. Exactly 12 hours\' notice succeeds', async () => {
    await Session.updateOne(
      { session_id: 'S005' },
      {
        $set: {
          start: '2026-12-21T22:00:00+05:30',
          start_at: new Date('2026-12-21T22:00:00+05:30'),
        },
      }
    );
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('11. More than 12 hours\' notice succeeds', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P001',
      role: 'parent',
      args: { session_id: 'S001', new_datetime: '2026-12-27T11:00:00+05:30' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('12. New time in the past is rejected', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-20T17:30:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('13. Missing timezone returns needs_clarification', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('needs_clarification');
  });

  test('14. Invalid timezone returns invalid_request', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+25:00' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('15. Winter-break date (Dec 30 to Jan 3) is rejected', async () => {
    for (const dt of ['2026-12-30T16:00:00+05:30', '2027-01-01T16:00:00+05:30', '2027-01-03T16:00:00+05:30']) {
      const res = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: dt },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    }
  });

  test('16. Mentor conflict (overlapping mentor M05 session S040 at 2026-12-29T18:00) is rejected', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-29T18:15:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('17. Student conflict (overlapping ST014 session S067 at 2026-12-26T18:00) is rejected', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-26T18:20:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('18. Same-time overlap with existing session is rejected', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-26T18:00:00+05:30' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('19. Non-overlapping adjacent session (immediately after S067 ends at 18:45) succeeds', async () => {
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-26T18:45:00+05:30' },
    });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test('20, 21 & 22. Third monthly reschedule succeeds, fourth is rejected, failed requests not counted', async () => {
    const times = [
      '2026-12-24T11:00:00+05:30',
      '2026-12-25T11:00:00+05:30',
      '2026-12-27T11:00:00+05:30',
    ];

    for (const dt of times) {
      const r = await request(app).post('/tools/reschedule_session').send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: dt },
      });
      expect(r.status).toBe(200);
    }

    // Failed attempt (winter break) should not affect anything; 4th attempt should fail on limit
    const fourth = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T11:00:00+05:30' },
    });
    expect(fourth.status).toBe(400);
    expect(fourth.body.error.code).toBe('invalid_request');
    expect(fourth.body.error.message).toMatch(/limit/i);
    expect(readActionLogs(testLogPath)).toHaveLength(3);
  });

  test('23. Reschedule count resets in a new calendar month', async () => {
    // Seed 3 historical reschedules in November 2026
    for (let i = 1; i <= 3; i += 1) {
      await appendActionLog(
        {
          action_type: 'reschedule_session',
          caller_id: 'P014',
          role: 'parent',
          student_id: 'ST014',
          resource_id: 'S005',
          details: { session_id: 'S005', previous_start: '2026-11-10T16:00:00+05:30', new_start: '2026-11-12T16:00:00+05:30' },
          timestamp: `2026-11-0${i}T10:00:00+05:30`,
        },
        testLogPath
      );
    }

    // In December 2026 (meta.now), monthly count is 0 so reschedule succeeds
    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(200);
  });

  test('24, 25 & 26. Update visible in list_sessions and exactly one valid JSONL entry written', async () => {
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });

    const listRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST014',
      role: 'teen',
      args: { student_id: 'ST014', status: 'upcoming' },
    });
    const s005 = listRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-28T17:30:00+05:30');

    const rawLines = fs.readFileSync(testLogPath, 'utf8').trim().split(/\r?\n/);
    expect(rawLines).toHaveLength(1);
    const parsed = JSON.parse(rawLines[0]);
    expect(parsed.action_type).toBe('reschedule_session');
    expect(parsed.resource_id).toBe('S005');
  });

  test('27. Concurrent reschedule attempts cannot bypass monthly limit', async () => {
    // Use 2 reschedules first
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-24T11:00:00+05:30' },
    });
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-25T11:00:00+05:30' },
    });

    // Fire 2 concurrent requests for the 3rd slot
    const [r1, r2] = await Promise.all([
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-27T11:00:00+05:30' },
      }),
      request(app).post('/tools/reschedule_session').send({
        caller_id: 'P014',
        role: 'parent',
        args: { session_id: 'S005', new_datetime: '2026-12-28T11:00:00+05:30' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);
    expect(readActionLogs(testLogPath)).toHaveLength(3);
  });

  test('28. Action-log write failure rolls back DB update and does not report success', async () => {
    jest.spyOn(fs.promises, 'appendFile').mockRejectedValueOnce(new Error('Disk full'));

    const res = await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });
    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);

    const s005 = await Session.findOne({ session_id: 'S005' }).lean();
    expect(s005.start).toBe('2026-12-29T16:30:00+05:30');
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('29. Reset after rescheduling restores original start time and clears log', async () => {
    await request(app).post('/tools/reschedule_session').send({
      caller_id: 'P014',
      role: 'parent',
      args: { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' },
    });

    const resetRes = await request(app).post('/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.ok).toBe(true);

    const listRes = await request(app).post('/tools/list_sessions').send({
      caller_id: 'ST014',
      role: 'teen',
      args: { student_id: 'ST014' },
    });
    const s005 = listRes.body.data.sessions.find((s) => s.session_id === 'S005');
    expect(s005.start).toBe('2026-12-29T16:30:00+05:30');
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });
});

describe('Escalate to coach action tests', () => {
  test('1 & 9. Valid escalation writes exactly one action-log entry', async () => {
    const res = await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P009',
      role: 'parent',
      args: {
        student_id: 'ST009',
        reason: '  mentor_change ',
        summary: '  Needs evening slots after 6 PM.  ',
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.task.coach_id).toBe('C02');
    expect(res.body.data.task.reason).toBe('mentor_change');

    const logs = readActionLogs(testLogPath);
    expect(logs).toHaveLength(1);
    expect(logs[0].action_type).toBe('escalate_to_coach');
    expect(logs[0].details.coach_id).toBe('C02');
  });

  test('2. Unauthorized student returns forbidden', async () => {
    const res = await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST009', reason: 'mentor_change', summary: 'Help' },
    });
    expect(res.status).toBe(403);
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('3. Nonexistent student returns not_found', async () => {
    const res = await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST999', reason: 'other', summary: 'Missing student' },
    });
    expect(res.status).toBe(404);
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('4. Missing assigned coach fails safely without logging', async () => {
    await Student.updateOne({ student_id: 'ST001' }, { $set: { coach_id: '' } });
    const res = await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST001', reason: 'support', summary: 'Needs help' },
    });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');

    // Also test deleted coach doc
    await resetDatabase(testLogPath);
    await Coach.deleteOne({ coach_id: 'C01' });
    const res2 = await request(app).post('/tools/escalate_to_coach').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST001', reason: 'support', summary: 'Needs help' },
    });
    expect(res2.status).toBe(404);
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('5, 6, 7 & 8. Empty, whitespace-only, or overly long reason/summary are rejected', async () => {
    const badCases = [
      { reason: '', summary: 'Valid summary' },
      { reason: '   ', summary: 'Valid summary' },
      { reason: 'valid', summary: '' },
      { reason: 'valid', summary: '   \t\n ' },
      { reason: 'a'.repeat(101), summary: 'Valid summary' },
      { reason: 'valid', summary: 'a'.repeat(2001) },
    ];

    for (const bad of badCases) {
      const res = await request(app).post('/tools/escalate_to_coach').send({
        caller_id: 'P001',
        role: 'parent',
        args: { student_id: 'ST001', ...bad },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    }
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });
});

describe('Log feedback action tests', () => {
  test('1 & 7. Valid feedback logs exactly one entry and preserves trimmed text', async () => {
    const res = await request(app).post('/tools/log_feedback').send({
      caller_id: 'ST010',
      role: 'teen',
      args: { student_id: 'ST010', text: '  Great mentor session today!  ' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.feedback.student_id).toBe('ST010');

    const logs = readActionLogs(testLogPath);
    expect(logs).toHaveLength(1);
    expect(logs[0].action_type).toBe('log_feedback');
    expect(logs[0].details.text).toBe('Great mentor session today!');
  });

  test('2. Unauthorized student returns forbidden', async () => {
    const res = await request(app).post('/tools/log_feedback').send({
      caller_id: 'ST001',
      role: 'teen',
      args: { student_id: 'ST010', text: 'Feedback' },
    });
    expect(res.status).toBe(403);
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('3. Nonexistent student returns not_found', async () => {
    const res = await request(app).post('/tools/log_feedback').send({
      caller_id: 'C01',
      role: 'coach',
      args: { student_id: 'ST999', text: 'Feedback' },
    });
    expect(res.status).toBe(404);
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });

  test('4, 5 & 6. Empty, whitespace-only, and overly long feedback are rejected', async () => {
    for (const text of ['', '   \n ', 'x'.repeat(2001)]) {
      const res = await request(app).post('/tools/log_feedback').send({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text },
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    }
    expect(readActionLogs(testLogPath)).toHaveLength(0);
  });
});
