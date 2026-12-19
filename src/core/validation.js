import { z } from 'zod';
import { AppError, invalidRequestError } from './errors.js';
import { normalizeDate } from './time.js';

export const ROLES = ['teen', 'parent', 'coach'];

const nonEmptyTrimmedString = (fieldName, maxLength = 200) =>
  z
    .string({ error: `${fieldName} must be a string.` })
    .trim()
    .min(1, `${fieldName} cannot be empty.`)
    .max(maxLength, `${fieldName} exceeds maximum length of ${maxLength}.`);

const dateStringSchema = (fieldName) =>
  nonEmptyTrimmedString(fieldName, 30).superRefine((val, ctx) => {
    try {
      normalizeDate(val);
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        message: err.message || `Invalid ${fieldName} date format.`,
      });
    }
  });

const plainObjectSchema = z.custom(
  (val) => typeof val === 'object' && val !== null && !Array.isArray(val),
  { message: 'args must be a JSON object.' }
);

export const requestEnvelopeSchema = z
  .object({
    caller_id: nonEmptyTrimmedString('caller_id', 64),
    role: z.enum(ROLES, {
      error: `role must be one of: ${ROLES.join(', ')}.`,
    }),
    args: plainObjectSchema,
  })
  .strict();

export const listStudentsArgsSchema = z
  .object({
    name: z
      .string({ error: 'name must be a string.' })
      .max(100, 'name exceeds maximum length of 100.')
      .optional(),
  })
  .strict();

export const getRoadmapArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id', 64),
  })
  .strict();

export const listSessionsArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id', 64),
    status: z
      .enum(['upcoming', 'past'], {
        error: "status must be 'upcoming' or 'past' when provided.",
      })
      .optional(),
  })
  .strict();

export const getProgressArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id', 64),
    from: dateStringSchema('from').optional(),
    to: dateStringSchema('to').optional(),
  })
  .strict();

export const searchFaqsArgsSchema = z
  .object({
    query: nonEmptyTrimmedString('query', 300),
  })
  .strict();

export const rescheduleSessionArgsSchema = z
  .object({
    session_id: nonEmptyTrimmedString('session_id', 64),
    new_datetime: nonEmptyTrimmedString('new_datetime', 64),
  })
  .strict();

export const escalateToCoachArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id', 64),
    reason: nonEmptyTrimmedString('reason', 100),
    summary: nonEmptyTrimmedString('summary', 2000),
  })
  .strict();

export const logFeedbackArgsSchema = z
  .object({
    student_id: nonEmptyTrimmedString('student_id', 64),
    text: nonEmptyTrimmedString('text', 2000),
  })
  .strict();

export function parseWithSchema(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const pathPrefix =
      firstIssue.path && firstIssue.path.length > 0
        ? `${firstIssue.path.join('.')}: `
        : '';
    throw invalidRequestError(`${pathPrefix}${firstIssue.message}`);
  }
  return result.data;
}

export function validateToolRequest(body, argsSchema) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalidRequestError('Request body must be a JSON object.');
  }
  try {
    const envelope = parseWithSchema(requestEnvelopeSchema, body);
    const args = parseWithSchema(argsSchema, envelope.args);
    return {
      caller_id: envelope.caller_id,
      role: envelope.role,
      args,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw invalidRequestError('Invalid request payload.');
  }
}
