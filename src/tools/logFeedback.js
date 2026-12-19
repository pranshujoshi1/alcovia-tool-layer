import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import {
  appendActionLog,
  nextSequentialResourceId,
  withActionLock,
} from '../core/actionLog.js';
import { logFeedbackArgsSchema, validateToolRequest } from '../core/validation.js';

export async function logFeedback(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, logFeedbackArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const student = await getAuthorizedStudent(caller, args.student_id);

  return withActionLock(async () => {
    const feedbackId = nextSequentialResourceId('FB', 'log_feedback');

    await appendActionLog({
      action_type: 'log_feedback',
      caller_id: caller.id,
      role: caller.role,
      student_id: student.student_id,
      resource_id: feedbackId,
      details: {
        feedback_id: feedbackId,
        text: args.text,
      },
    });

    return {
      feedback: {
        feedback_id: feedbackId,
        student_id: student.student_id,
      },
    };
  });
}
