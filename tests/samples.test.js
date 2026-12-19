import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import app from '../src/app.js';
import { connectDB, disconnectDB } from '../src/db/connect.js';
import { resetDatabase } from '../src/db/seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_CALLS_PATH = path.resolve(__dirname, '../data/sample_calls.json');
const sampleCalls = JSON.parse(fs.readFileSync(SAMPLE_CALLS_PATH, 'utf8'));

const testLogPath = path.join(os.tmpdir(), `alcovia-samples-${process.pid}.jsonl`);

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

describe('Sample calls compatibility suite', () => {
  for (const sample of sampleCalls) {
    test(`${sample.tool} matches expected sample response`, async () => {
      const res = await request(app)
        .post(`/tools/${sample.tool}`)
        .send(sample.request);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(sample.response.ok);

      if (sample.tool === 'search_faqs') {
        expect(Array.isArray(res.body.data.results)).toBe(true);
        expect(res.body.data.results.length).toBeGreaterThan(0);
        expect(res.body.data.results[0]).toEqual(sample.response.response?.results?.[0] ?? sample.response.data.results[0]);
      } else if (sample.tool === 'escalate_to_coach') {
        expect(res.body.data.task).toMatchObject({
          student_id: sample.response.data.task.student_id,
          coach_id: sample.response.data.task.coach_id,
          reason: sample.response.data.task.reason,
        });
        expect(typeof res.body.data.task.task_id).toBe('string');
        expect(res.body.data.task.task_id.length).toBeGreaterThan(0);
      } else if (sample.tool === 'log_feedback') {
        expect(res.body.data.feedback).toMatchObject({
          student_id: sample.response.data.feedback.student_id,
        });
        expect(typeof res.body.data.feedback.feedback_id).toBe('string');
        expect(res.body.data.feedback.feedback_id.length).toBeGreaterThan(0);
      } else {
        expect(res.body).toEqual(sample.response);
      }
    });
  }
});
