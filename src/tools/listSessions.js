import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import { getNow, isPast, isUpcoming } from '../core/time.js';
import { listSessionsArgsSchema, validateToolRequest } from '../core/validation.js';
import { Session } from '../db/models.js';

export function getEffectiveSessionStatus(session, referenceNow = getNow()) {
  if (session.status === 'scheduled' && isPast(session.start_at, referenceNow)) {
    return 'completed';
  }
  return session.status;
}

export function projectSession(session, referenceNow = getNow()) {
  return {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: getEffectiveSessionStatus(session, referenceNow),
    summary: session.summary ?? null,
  };
}

export async function listSessions(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, listSessionsArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const student = await getAuthorizedStudent(caller, args.student_id);

  const now = getNow();
  const sessions = await Session.find({ student_id: student.student_id })
    .sort({ start_at: 1, session_id: 1 })
    .lean();

  let filtered = sessions;
  if (args.status === 'upcoming') {
    filtered = sessions.filter((s) => {
      const effectiveStatus = getEffectiveSessionStatus(s, now);
      return isUpcoming(s.start_at, now) && effectiveStatus === 'scheduled';
    });
  } else if (args.status === 'past') {
    filtered = sessions.filter((s) => isPast(s.start_at, now));
  }

  return {
    sessions: filtered.map((s) => projectSession(s, now)),
  };
}
