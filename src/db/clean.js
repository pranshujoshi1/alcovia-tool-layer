import { formatDate, normalizeDate, parseDate } from '../core/time.js';

export function normalizeId(id) {
  if (typeof id !== 'string') {
    return '';
  }
  return id.trim().toUpperCase();
}

export function normalizeDisplayName(name) {
  if (typeof name !== 'string') {
    return '';
  }
  const collapsed = name.trim().replace(/\s+/g, ' ');
  if (!collapsed) {
    return '';
  }

  return collapsed
    .split(' ')
    .map((word) => {
      if (word === word.toLowerCase() || word === word.toUpperCase()) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      return word;
    })
    .join(' ');
}

function normalizeOptionalString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function cleanStudents(rawStudents) {
  return rawStudents.map((s) => ({
    student_id: normalizeId(s.student_id),
    name: normalizeDisplayName(s.name),
    grade: Number(s.grade),
    coach_id: normalizeId(s.coach_id),
    parent_ids: Array.isArray(s.parent_ids) ? s.parent_ids.map(normalizeId) : [],
    status: String(s.status || 'active').trim().toLowerCase(),
    joined_on: s.joined_on ? normalizeDate(s.joined_on) : null,
  }));
}

export function cleanParents(rawParents) {
  return rawParents.map((p) => ({
    parent_id: normalizeId(p.parent_id),
    name: normalizeDisplayName(p.name),
    student_ids: Array.isArray(p.student_ids) ? p.student_ids.map(normalizeId) : [],
  }));
}

export function cleanCoaches(rawCoaches) {
  return rawCoaches.map((c) => ({
    coach_id: normalizeId(c.coach_id),
    name: normalizeDisplayName(c.name),
    student_ids: Array.isArray(c.student_ids) ? c.student_ids.map(normalizeId) : [],
  }));
}

export function cleanRoadmaps(rawRoadmaps) {
  return rawRoadmaps.map((r) => ({
    student_id: normalizeId(r.student_id),
    updated_at: normalizeDate(r.updated_at),
    goals: Array.isArray(r.goals)
      ? r.goals.map((g) => ({
          goal_id: String(g.goal_id).trim(),
          title: String(g.title).trim(),
          milestones: Array.isArray(g.milestones)
            ? g.milestones.map((m) => ({
                milestone_id: String(m.milestone_id).trim(),
                title: String(m.title).trim(),
                status: String(m.status).trim().toLowerCase(),
                due_date: normalizeDate(m.due_date),
              }))
            : [],
        }))
      : [],
  }));
}

export function cleanSessions(rawSessions) {
  const seen = new Map();

  for (const s of rawSessions) {
    const sessionId = normalizeId(s.session_id);
    const startAt = parseDate(s.start);
    const normalized = {
      session_id: sessionId,
      student_id: normalizeId(s.student_id),
      mentor_id: normalizeId(s.mentor_id),
      mentor_name: normalizeDisplayName(s.mentor_name),
      type: String(s.type).trim(),
      start: formatDate(startAt),
      start_at: startAt,
      duration_min: Number(s.duration_min ?? 45),
      status: String(s.status).trim().toLowerCase(),
      summary: normalizeOptionalString(s.summary_for_family),
    };

    if (!seen.has(sessionId)) {
      seen.set(sessionId, normalized);
    } else {
      const existing = seen.get(sessionId);
      const isIdentical =
        existing.student_id === normalized.student_id &&
        existing.mentor_id === normalized.mentor_id &&
        existing.start === normalized.start &&
        existing.duration_min === normalized.duration_min &&
        existing.status === normalized.status &&
        existing.summary === normalized.summary;
      if (!isIdentical) {
        throw new Error(`Conflicting duplicate session_id detected: ${sessionId}`);
      }
    }
  }

  return Array.from(seen.values());
}

export function cleanLogs(rawLogs) {
  return rawLogs.map((entry) => ({
    log_id: normalizeId(entry.log_id),
    student_id: normalizeId(entry.student_id),
    date: normalizeDate(entry.date),
    text: String(entry.text).trim(),
    logged_by: entry.logged_by ? normalizeId(entry.logged_by) : null,
  }));
}

export function cleanFaqs(rawFaqs) {
  const byQuestion = new Map();

  for (const f of rawFaqs) {
    const normalized = {
      faq_id: normalizeId(f.faq_id),
      question: String(f.question).trim(),
      answer: String(f.answer).trim(),
      category: String(f.category || 'general').trim().toLowerCase(),
      updated_at: normalizeDate(f.updated_at),
      audience: String(f.audience || 'all').trim().toLowerCase(),
    };

    const key = `${normalized.audience}::${normalized.question.toLowerCase()}`;
    const existing = byQuestion.get(key);
    if (!existing || normalized.updated_at > existing.updated_at) {
      byQuestion.set(key, normalized);
    }
  }

  return Array.from(byQuestion.values());
}

export { normalizeDate as toIsoDate };
