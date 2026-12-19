import {
  escalateToCoachArgsSchema,
  getProgressArgsSchema,
  getRoadmapArgsSchema,
  listSessionsArgsSchema,
  listStudentsArgsSchema,
  logFeedbackArgsSchema,
  rescheduleSessionArgsSchema,
  searchFaqsArgsSchema,
  validateToolRequest,
} from '../src/core/validation.js';

describe('Zod validation schemas', () => {
  test('Envelope rejects missing caller_id, invalid role, missing args, string/array args', () => {
    const invalidBodies = [
      null,
      undefined,
      'string',
      [],
      { role: 'parent', args: {} },
      { caller_id: '', role: 'parent', args: {} },
      { caller_id: '   ', role: 'parent', args: {} },
      { caller_id: 123, role: 'parent', args: {} },
      { caller_id: 'P001', role: 'superuser', args: {} },
      { caller_id: 'P001', role: 'parent' },
      { caller_id: 'P001', role: 'parent', args: 'bad' },
      { caller_id: 'P001', role: 'parent', args: [] },
      { caller_id: 'P001', role: 'parent', args: null },
      { caller_id: 'P001', role: 'parent', args: {}, extra: 1 },
    ];

    for (const body of invalidBodies) {
      expect(() => validateToolRequest(body, listStudentsArgsSchema)).toThrow();
    }
  });

  test('listStudentsArgsSchema accepts empty object or string name and rejects invalid types/extra keys', () => {
    expect(listStudentsArgsSchema.safeParse({}).success).toBe(true);
    expect(listStudentsArgsSchema.safeParse({ name: 'Aarav' }).success).toBe(true);
    expect(listStudentsArgsSchema.safeParse({ name: 42 }).success).toBe(false);
    expect(listStudentsArgsSchema.safeParse({ name: null }).success).toBe(false);
    expect(listStudentsArgsSchema.safeParse({ name: 'a'.repeat(101) }).success).toBe(false);
    expect(listStudentsArgsSchema.safeParse({ extra: 'x' }).success).toBe(false);
  });

  test('getRoadmapArgsSchema requires non-empty student_id and rejects unexpected fields', () => {
    expect(getRoadmapArgsSchema.safeParse({ student_id: 'ST001' }).success).toBe(true);
    expect(getRoadmapArgsSchema.safeParse({ student_id: '' }).success).toBe(false);
    expect(getRoadmapArgsSchema.safeParse({ student_id: '   ' }).success).toBe(false);
    expect(getRoadmapArgsSchema.safeParse({}).success).toBe(false);
    expect(getRoadmapArgsSchema.safeParse({ student_id: 'ST001', extra: 1 }).success).toBe(false);
  });

  test('listSessionsArgsSchema validates status enum', () => {
    expect(listSessionsArgsSchema.safeParse({ student_id: 'ST001' }).success).toBe(true);
    expect(listSessionsArgsSchema.safeParse({ student_id: 'ST001', status: 'upcoming' }).success).toBe(true);
    expect(listSessionsArgsSchema.safeParse({ student_id: 'ST001', status: 'past' }).success).toBe(true);
    expect(listSessionsArgsSchema.safeParse({ student_id: 'ST001', status: 'cancelled' }).success).toBe(false);
    expect(listSessionsArgsSchema.safeParse({ student_id: 'ST001', status: 123 }).success).toBe(false);
  });

  test('getProgressArgsSchema validates YYYY-MM-DD and DD/MM/YYYY dates and rejects invalid dates', () => {
    expect(getProgressArgsSchema.safeParse({ student_id: 'ST001', from: '2026-11-01', to: '17/12/2026' }).success).toBe(true);
    expect(getProgressArgsSchema.safeParse({ student_id: 'ST001', from: 'Dec 17' }).success).toBe(false);
    expect(getProgressArgsSchema.safeParse({ student_id: 'ST001', to: '2026-02-30' }).success).toBe(false);
    expect(getProgressArgsSchema.safeParse({ student_id: 'ST001', from: '' }).success).toBe(false);
  });

  test('searchFaqsArgsSchema rejects empty, whitespace-only, wrong type, and too-long queries', () => {
    expect(searchFaqsArgsSchema.safeParse({ query: 'winter break' }).success).toBe(true);
    expect(searchFaqsArgsSchema.safeParse({ query: '' }).success).toBe(false);
    expect(searchFaqsArgsSchema.safeParse({ query: '   ' }).success).toBe(false);
    expect(searchFaqsArgsSchema.safeParse({ query: null }).success).toBe(false);
    expect(searchFaqsArgsSchema.safeParse({ query: 'q'.repeat(301) }).success).toBe(false);
  });

  test('rescheduleSessionArgsSchema requires non-empty session_id and new_datetime', () => {
    expect(rescheduleSessionArgsSchema.safeParse({ session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' }).success).toBe(true);
    expect(rescheduleSessionArgsSchema.safeParse({ session_id: '', new_datetime: '2026-12-28T17:30:00+05:30' }).success).toBe(false);
    expect(rescheduleSessionArgsSchema.safeParse({ session_id: 'S005' }).success).toBe(false);
    expect(rescheduleSessionArgsSchema.safeParse({ session_id: 'S005', new_datetime: '   ' }).success).toBe(false);
  });

  test('escalateToCoachArgsSchema enforces required fields and length bounds', () => {
    expect(escalateToCoachArgsSchema.safeParse({ student_id: 'ST009', reason: 'mentor_change', summary: 'Evening preferred' }).success).toBe(true);
    expect(escalateToCoachArgsSchema.safeParse({ student_id: 'ST009', reason: '', summary: 'Evening preferred' }).success).toBe(false);
    expect(escalateToCoachArgsSchema.safeParse({ student_id: 'ST009', reason: 'r'.repeat(101), summary: 'ok' }).success).toBe(false);
    expect(escalateToCoachArgsSchema.safeParse({ student_id: 'ST009', reason: 'ok', summary: 's'.repeat(2001) }).success).toBe(false);
  });

  test('logFeedbackArgsSchema enforces non-empty text and max length', () => {
    expect(logFeedbackArgsSchema.safeParse({ student_id: 'ST010', text: 'Helpful session' }).success).toBe(true);
    expect(logFeedbackArgsSchema.safeParse({ student_id: 'ST010', text: '' }).success).toBe(false);
    expect(logFeedbackArgsSchema.safeParse({ student_id: 'ST010', text: '   ' }).success).toBe(false);
    expect(logFeedbackArgsSchema.safeParse({ student_id: 'ST010', text: 't'.repeat(2001) }).success).toBe(false);
  });
});
