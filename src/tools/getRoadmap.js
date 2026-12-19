import { getAuthorizedStudent, validateCaller } from '../core/access.js';
import { notFoundError } from '../core/errors.js';
import { getRoadmapArgsSchema, validateToolRequest } from '../core/validation.js';
import { ProgressLog, Roadmap } from '../db/models.js';

export function detectRoadmapProgressDiscrepancies(roadmap, logs) {
  if (!roadmap || !Array.isArray(logs) || logs.length === 0) {
    return [];
  }

  const warnings = [];
  const sortedLogs = [...logs].sort((a, b) => a.date.localeCompare(b.date));

  for (const goal of roadmap.goals || []) {
    for (const milestone of goal.milestones || []) {
      if (milestone.status !== 'done') {
        continue;
      }
      const titleLower = milestone.title.toLowerCase();
      const conflictingLogs = sortedLogs.filter((entry) => {
        const textLower = entry.text.toLowerCase();
        const mentionsMilestone = textLower.includes(titleLower);
        const indicatesIncomplete =
          textLower.includes('pending') ||
          textLower.includes('not submitted') ||
          textLower.includes('not started') ||
          textLower.includes('incomplete');
        return mentionsMilestone && indicatesIncomplete && entry.date >= roadmap.updated_at;
      });

      if (conflictingLogs.length > 0) {
        const latestLog = conflictingLogs[conflictingLogs.length - 1];
        warnings.push(
          `Discrepancy detected for milestone '${milestone.title}' (${milestone.milestone_id}): roadmap status is 'done', while progress log ${latestLog.log_id} (${latestLog.date}) reports it is still pending.`
        );
      }
    }
  }

  return warnings;
}

export async function getRoadmap(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, getRoadmapArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const student = await getAuthorizedStudent(caller, args.student_id);

  const roadmap = await Roadmap.findOne({ student_id: student.student_id }).lean();
  if (!roadmap) {
    throw notFoundError(`No roadmap found for student ${student.student_id}.`);
  }

  const logs = await ProgressLog.find({ student_id: student.student_id })
    .sort({ date: 1, log_id: 1 })
    .lean();

  const projected = {
    student_id: roadmap.student_id,
    updated_at: roadmap.updated_at,
    goals: (roadmap.goals || []).map((g) => ({
      goal_id: g.goal_id,
      title: g.title,
      milestones: (g.milestones || []).map((m) => ({
        milestone_id: m.milestone_id,
        title: m.title,
        status: m.status,
        due_date: m.due_date,
      })),
    })),
  };

  const warnings = detectRoadmapProgressDiscrepancies(projected, logs);
  if (warnings.length > 0) {
    projected.warnings = warnings;
  }

  return projected;
}
