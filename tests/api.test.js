import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { resetDatabase } from '../src/db/seed.js';

const testLogPath = path.join(os.tmpdir(), `alcovia-api-${process.pid}.jsonl`);

const EXPECTED_TOOLS = [
  'list_students',
  'get_roadmap',
  'list_sessions',
  'get_progress',
  'search_faqs',
  'reschedule_session',
  'escalate_to_coach',
  'log_feedback',
];

beforeAll(async () => {
  process.env.ACTIONS_LOG_PATH = testLogPath;
  await connectDB();
  await resetDatabase(testLogPath);
});

afterAll(async () => {
  await disconnectDB();
  if (fs.existsSync(testLogPath)) {
    fs.unlinkSync(testLogPath);
  }
});

describe('HTTP API and Tool Registry tests', () => {
  test('1-5. GET /tools returns all 8 tools with descriptions and JSON schemas', async () => {
    const res = await request(app).get('/tools');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const tools = res.body.data.tools;
    expect(tools).toHaveLength(8);
    expect(tools.map((t) => t.name)).toEqual(EXPECTED_TOOLS);

    for (const tool of tools) {
      expect(typeof tool.description).toBe('string');
      expect(tool.description.length).toBeGreaterThan(50);
      expect(tool.input_schema).toBeDefined();
      expect(tool.input_schema.type).toBe('object');
      expect(tool.input_schema.additionalProperties).toBe(false);
    }
  });

  test('6. POST /reset returns ok and restores clean state', async () => {
    const res = await request(app).post('/reset');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: { reset: true } });
  });

  test('7. Malformed JSON returns 400 invalid_request without stack trace', async () => {
    const res = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send('{"caller_id": "P001", ');

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
    expect(JSON.stringify(res.body)).not.toMatch(/SyntaxError|at\s+\w+\s*\(/);
  });

  test('8. Missing request body returns 400 invalid_request', async () => {
    const res = await request(app).post('/tools/list_students');
    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('9. Invalid role returns 400 invalid_request', async () => {
    const res = await request(app).post('/tools/list_students').send({
      caller_id: 'P001',
      role: 'admin',
      args: {},
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
  });

  test('10. Invalid endpoint returns 404 not_found', async () => {
    const res1 = await request(app).post('/tools/nonexistent_tool').send({});
    expect(res1.status).toBe(404);
    expect(res1.body.error.code).toBe('not_found');

    const res2 = await request(app).get('/unknown');
    expect(res2.status).toBe(404);
    expect(res2.body.error.code).toBe('not_found');
  });

  test('11. Invalid HTTP method returns 405 invalid_request', async () => {
    const res1 = await request(app).get('/tools/list_students');
    expect(res1.status).toBe(405);
    expect(res1.body.error.code).toBe('invalid_request');

    const res2 = await request(app).post('/tools');
    expect(res2.status).toBe(405);
    expect(res2.body.error.code).toBe('invalid_request');
  });

  test('12. Unexpected fields in envelope or args are rejected', async () => {
    const res1 = await request(app).post('/tools/list_students').send({
      caller_id: 'P001',
      role: 'parent',
      args: {},
      extra: 'nope',
    });
    expect(res1.status).toBe(400);
    expect(res1.body.error.code).toBe('invalid_request');

    const res2 = await request(app).post('/tools/list_students').send({
      caller_id: 'P001',
      role: 'parent',
      args: { unexpected: true },
    });
    expect(res2.status).toBe(400);
    expect(res2.body.error.code).toBe('invalid_request');
  });

  test('13 & 14. Error responses never expose stack traces or file paths', async () => {
    const res = await request(app).post('/tools/get_roadmap').send({
      caller_id: 'P001',
      role: 'parent',
      args: { student_id: 'ST015' },
    });
    expect(res.body.ok).toBe(false);
    expect(Object.keys(res.body).sort()).toEqual(['error', 'ok']);
    expect(Object.keys(res.body.error).sort()).toEqual(['code', 'message']);
    expect(JSON.stringify(res.body)).not.toContain('C:\\');
    expect(JSON.stringify(res.body)).not.toContain('/src/');
    expect(JSON.stringify(res.body)).not.toContain('stack');
  });

  test('15. Oversized JSON payload (>1MB) returns 413 invalid_request without stack trace', async () => {
    const res = await request(app)
      .post('/tools/log_feedback')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({
        caller_id: 'ST010',
        role: 'teen',
        args: { student_id: 'ST010', text: 'x'.repeat(1100000) },
      }));
    expect(res.status).toBe(413);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('invalid_request');
  });
});
