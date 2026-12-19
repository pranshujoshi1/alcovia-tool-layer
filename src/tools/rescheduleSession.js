import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import {
  appendActionLog,
  countMonthlyReschedules,
  withActionLock,
} from '../core/actionLog.js';
import { invalidRequestError, notFoundError } from '../core/errors.js';
import {
  formatDate,
  getIstDateString,
  getIstYearMonth,
  getNow,
  isPast,
  parseDate,
} from '../core/time.js';
import { rescheduleSessionArgsSchema, validateToolRequest } from '../core/validation.js';
import { normalizeId } from '../db/clean.js';
import { Faq, Session } from '../db/models.js';
import { getEffectiveSessionStatus, projectSession } from './listSessions.js';

const MONTHS = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

async function getReschedulePolicy() {
  const faq = await Faq.findOne({ question: /reschedule a session/i })
    .sort({ updated_at: -1 })
    .lean();

  if (!faq) {
    throw new Error('Reschedule policy FAQ is missing from the database.');
  }

  const noticeMatch = /(\d+)\s+hours?'?\s+notice/i.exec(faq.answer);
  const limitMatch = /up\s+to\s+(\d+)\s+sessions?\s+a\s+month/i.exec(faq.answer);

  if (!noticeMatch || !limitMatch) {
    throw new Error('Unable to parse reschedule policy parameters from FAQ.');
  }

  return {
    noticeHours: Number(noticeMatch[1]),
    monthlyLimit: Number(limitMatch[1]),
  };
}

async function getWinterBreakWindow() {
  const faq = await Faq.findOne({ question: /winter break/i })
    .sort({ updated_at: -1 })
    .lean();

  if (!faq) {
    return null;
  }

  const match = /from\s+(\d{1,2})\s+([A-Za-z]+)\s+to\s+(\d{1,2})\s+([A-Za-z]+)/i.exec(
    faq.answer
  );
  if (!match) {
    return null;
  }

  const startMonth = MONTHS[match[2].toLowerCase()];
  const endMonth = MONTHS[match[4].toLowerCase()];
  if (!startMonth || !endMonth) {
    return null;
  }

  return {
    startMMDD: `${startMonth}-${String(Number(match[1])).padStart(2, '0')}`,
    endMMDD: `${endMonth}-${String(Number(match[3])).padStart(2, '0')}`,
    label: `${match[1]} ${match[2]} to ${match[3]} ${match[4]}`,
  };
}

function isWithinWinterBreak(startAt, durationMin, winterBreak) {
  if (!winterBreak) {
    return false;
  }
  const endInstant = new Date(startAt.getTime() + Math.max(durationMin - 1, 0) * 60 * 1000);
  const startMMDD = getIstDateString(startAt).slice(5);
  const endMMDD = getIstDateString(endInstant).slice(5);

  const checkMMDD = (mmdd) => {
    if (winterBreak.startMMDD <= winterBreak.endMMDD) {
      return mmdd >= winterBreak.startMMDD && mmdd <= winterBreak.endMMDD;
    }
    // Wrap-around across calendar year boundary (e.g. 12-30 to 01-03)
    return mmdd >= winterBreak.startMMDD || mmdd <= winterBreak.endMMDD;
  };

  return checkMMDD(startMMDD) || checkMMDD(endMMDD);
}

export async function rescheduleSession(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, rescheduleSessionArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const sessionId = normalizeId(args.session_id);

  return withActionLock(async () => {
    const session = await Session.findOne({ session_id: sessionId }).lean();
    if (!session) {
      throw notFoundError(`Session ${sessionId} was not found.`);
    }

    await getAuthorizedStudent(caller, session.student_id);

    // Parse new_datetime after authorization so unauthorized callers cannot probe input semantics
    const newStartAt = parseDate(args.new_datetime);

    const now = getNow();
    const effectiveStatus = getEffectiveSessionStatus(session, now);

    if (effectiveStatus === 'cancelled') {
      throw invalidRequestError('Cancelled sessions cannot be rescheduled.');
    }
    if (effectiveStatus === 'completed' || isPast(session.start_at, now)) {
      throw invalidRequestError('Completed or past sessions cannot be rescheduled.');
    }
    if (effectiveStatus !== 'scheduled') {
      throw invalidRequestError('This session is not eligible for rescheduling.');
    }

    const [policy, winterBreak] = await Promise.all([
      getReschedulePolicy(),
      getWinterBreakWindow(),
    ]);

    const noticeMs = session.start_at.getTime() - now.getTime();
    const requiredNoticeMs = policy.noticeHours * 60 * 60 * 1000;
    if (noticeMs < requiredNoticeMs) {
      throw invalidRequestError(
        `Sessions require at least ${policy.noticeHours} hours' notice before the original start time to reschedule.`
      );
    }

    if (newStartAt.getTime() <= now.getTime()) {
      throw invalidRequestError('new_datetime must be in the future.');
    }

    if (newStartAt.getTime() === session.start_at.getTime()) {
      throw invalidRequestError('new_datetime is the same as the current start time.');
    }

    if (isWithinWinterBreak(newStartAt, session.duration_min, winterBreak)) {
      throw invalidRequestError(
        `Sessions cannot be scheduled during the winter break (${winterBreak.label}).`
      );
    }

    const currentYearMonth = getIstYearMonth(now);
    const usedReschedules = countMonthlyReschedules(session.student_id, currentYearMonth);
    if (usedReschedules >= policy.monthlyLimit) {
      throw invalidRequestError(
        `Monthly reschedule limit of ${policy.monthlyLimit} per calendar month has been reached for student ${session.student_id}.`
      );
    }

    const newEndAt = new Date(newStartAt.getTime() + session.duration_min * 60 * 1000);

    const potentialConflicts = await Session.find({
      session_id: { $ne: session.session_id },
      status: { $ne: 'cancelled' },
      $or: [
        { student_id: session.student_id },
        { mentor_id: session.mentor_id },
      ],
    }).lean();

    for (const other of potentialConflicts) {
      const otherStartMs = other.start_at.getTime();
      const otherEndMs = otherStartMs + other.duration_min * 60 * 1000;
      const overlaps =
        otherStartMs < newEndAt.getTime() && newStartAt.getTime() < otherEndMs;

      if (overlaps) {
        if (other.student_id === session.student_id) {
          throw invalidRequestError(
            `Student ${session.student_id} already has session ${other.session_id} during that time slot.`
          );
        }
        throw invalidRequestError(
          `Mentor ${session.mentor_name} already has a conflicting session during that time slot.`
        );
      }
    }

    const previousStart = session.start;
    const previousStartAt = session.start_at;
    const newStartFormatted = formatDate(newStartAt);

    const updated = await Session.findOneAndUpdate(
      { session_id: session.session_id },
      { $set: { start: newStartFormatted, start_at: newStartAt } },
      { returnDocument: 'after' }
    ).lean();

    try {
      await appendActionLog({
        action_type: 'reschedule_session',
        caller_id: caller.id,
        role: caller.role,
        student_id: session.student_id,
        resource_id: session.session_id,
        details: {
          session_id: session.session_id,
          previous_start: previousStart,
          new_start: newStartFormatted,
        },
      });
    } catch (logError) {
      await Session.updateOne(
        { session_id: session.session_id },
        { $set: { start: previousStart, start_at: previousStartAt } }
      );
      throw logError;
    }

    return {
      session: projectSession(updated, now),
    };
  });
}
