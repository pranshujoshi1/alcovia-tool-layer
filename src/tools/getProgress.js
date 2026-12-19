import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import { invalidRequestError } from '../core/errors.js';
import { normalizeDate } from '../core/time.js';
import { getProgressArgsSchema, validateToolRequest } from '../core/validation.js';
import { ProgressLog, Roadmap } from '../db/models.js';
import { detectRoadmapProgressDiscrepancies } from './getRoadmap.js';

export async function getProgress(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, getProgressArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const student = await getAuthorizedStudent(caller, args.student_id);

  const fromDate = args.from ? normalizeDate(args.from) : null;
  const toDate = args.to ? normalizeDate(args.to) : null;

  if (fromDate && toDate && fromDate > toDate) {
    throw invalidRequestError("'from' date cannot be later than 'to' date.");
  }

  const query = { student_id: student.student_id };
  if (fromDate || toDate) {
    query.date = {};
    if (fromDate) {
      query.date.$gte = fromDate;
    }
    if (toDate) {
      query.date.$lte = toDate;
    }
  }

  const entries = await ProgressLog.find(query)
    .sort({ date: 1, log_id: 1 })
    .lean();

  const projectedEntries = entries.map((entry) => ({
    log_id: entry.log_id,
    student_id: entry.student_id,
    date: entry.date,
    text: entry.text,
  }));

  const roadmap = await Roadmap.findOne({ student_id: student.student_id }).lean();
  const warnings = detectRoadmapProgressDiscrepancies(roadmap, projectedEntries);

  const response = { entries: projectedEntries };
  if (warnings.length > 0) {
    response.warnings = warnings;
  }

  return response;
}
