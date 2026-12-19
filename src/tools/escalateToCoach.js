import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import {
  appendActionLog,
  nextSequentialResourceId,
  withActionLock,
} from '../core/actionLog.js';
import { notFoundError } from '../core/errors.js';
import { escalateToCoachArgsSchema, validateToolRequest } from '../core/validation.js';
import { Coach } from '../db/models.js';

export async function escalateToCoach(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, escalateToCoachArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const student = await getAuthorizedStudent(caller, args.student_id);

  if (!student.coach_id) {
    throw notFoundError(`No coach is assigned to student ${student.student_id}.`);
  }

  const coach = await Coach.findOne({ coach_id: student.coach_id }).lean();
  if (!coach) {
    throw notFoundError(`Assigned coach ${student.coach_id} was not found.`);
  }

  return withActionLock(async () => {
    const taskId = nextSequentialResourceId('T', 'escalate_to_coach');

    await appendActionLog({
      action_type: 'escalate_to_coach',
      caller_id: caller.id,
      role: caller.role,
      student_id: student.student_id,
      resource_id: taskId,
      details: {
        task_id: taskId,
        coach_id: coach.coach_id,
        reason: args.reason,
        summary: args.summary,
      },
    });

    return {
      task: {
        task_id: taskId,
        student_id: student.student_id,
        coach_id: coach.coach_id,
        reason: args.reason,
      },
    };
  });
}
