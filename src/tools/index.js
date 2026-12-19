import { listStudents } from './listStudents.js';
import { getRoadmap } from './getRoadmap.js';
import { listSessions } from './listSessions.js';
import { getProgress } from './getProgress.js';
import { searchFaqs } from './searchFaqs.js';
import { rescheduleSession } from './rescheduleSession.js';
import { escalateToCoach } from './escalateToCoach.js';
import { logFeedback } from './logFeedback.js';

export const TOOL_REGISTRY = [
  {
    name: 'list_students',
    description:
      'List the students that the authenticated caller is authorized to view or act for. Use this tool first when you need to discover a student_id, check which children belong to a parent, check which students are assigned to a coach, or filter authorized students by name. Optional argument: name (case-insensitive substring filter, max 100 chars). Authorization: teens see only themselves, parents see only their linked children, and coaches see only their assigned students. Never returns phone numbers, email addresses, or private notes.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          maxLength: 100,
          description: 'Optional case-insensitive partial or full student name to filter results.',
        },
      },
      additionalProperties: false,
    },
    handler: listStudents,
  },
  {
    name: 'get_roadmap',
    description:
      'Retrieve a student\'s personal roadmap containing their goals, milestones, statuses, and due dates. Use this tool when the user asks about a student\'s goals, milestones, or roadmap progress. Required argument: student_id (e.g., "ST001"). Authorization: caller must be the student, a linked parent, or the student\'s assigned coach. Returns not_found if the student does not exist or has no roadmap (e.g., newly onboarded students). Does not invent missing milestones or alter stored statuses.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the student whose roadmap is requested.',
        },
      },
      required: ['student_id'],
      additionalProperties: false,
    },
    handler: getRoadmap,
  },
  {
    name: 'list_sessions',
    description:
      'List mentor sessions for an authorized student, sorted chronologically by start time (earliest first) with timestamps normalized to IST (+05:30). Use this tool when the user asks about upcoming, past, or all scheduled sessions. Required argument: student_id. Optional argument: status ("upcoming" for active future scheduled sessions excluding cancelled ones, or "past" for sessions before the current application time; omit to list all sessions). Authorization: caller must be the student, a linked parent, or the student\'s assigned coach. Never exposes internal mentor notes.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the student.',
        },
        status: {
          type: 'string',
          enum: ['upcoming', 'past'],
          description: 'Optional filter: "upcoming" (active future sessions) or "past" (completed/past sessions). Omit to return all sessions.',
        },
      },
      required: ['student_id'],
      additionalProperties: false,
    },
    handler: listSessions,
  },
  {
    name: 'get_progress',
    description:
      'Retrieve chronological progress log entries for an authorized student. Use this tool when the user asks for recent progress notes, coach check-in summaries, or activity within a date range. Required argument: student_id. Optional arguments: from and to (inclusive dates in YYYY-MM-DD or DD/MM/YYYY format). Authorization: caller must be the student, a linked parent, or the student\'s assigned coach. Does not fabricate missing logs or expose unauthorized private records.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the student.',
        },
        from: {
          type: 'string',
          minLength: 1,
          maxLength: 30,
          description: 'Optional inclusive start date in YYYY-MM-DD or DD/MM/YYYY format.',
        },
        to: {
          type: 'string',
          minLength: 1,
          maxLength: 30,
          description: 'Optional inclusive end date in YYYY-MM-DD or DD/MM/YYYY format.',
        },
      },
      required: ['student_id'],
      additionalProperties: false,
    },
    handler: getProgress,
  },
  {
    name: 'search_faqs',
    description:
      'Search Alcovia\'s programme FAQs and policies by keyword or question text using deterministic relevance ranking. Use this tool when the user asks general questions about programme rules, session length, rescheduling policy, refunds, winter break, workshops, or (for coaches only) internal coaching policies. Required argument: query (non-empty string, max 300 chars). Authorization: teens and parents can only retrieve public ("all") FAQs; coaches can also retrieve internal coach-only FAQs. Returns only relevant matches using the newest authoritative policy when rules were updated.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 300,
          description: 'Non-empty search query or question.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    handler: searchFaqs,
  },
  {
    name: 'reschedule_session',
    description:
      'Reschedule an eligible upcoming mentor session to a new date and time. Use this tool only when the user explicitly asks to move a specific scheduled session. Required arguments: session_id, and new_datetime (ISO 8601 timestamp with an explicit timezone offset such as "+05:30" or "Z"; timestamps without a timezone return needs_clarification). Constraints enforced by backend: caller must be authorized for the student; cancelled, completed, or past sessions cannot be rescheduled; at least 12 hours\' notice before the original start time is required; new_datetime must be in the future, outside winter break (30 December to 3 January), and free of student or mentor time overlaps; maximum 3 successful reschedules per student per calendar month.',
    input_schema: {
      type: 'object',
      properties: {
        session_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the session to reschedule.',
        },
        new_datetime: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'New start timestamp in ISO 8601 format with explicit timezone (e.g. "2026-12-28T17:30:00+05:30").',
        },
      },
      required: ['session_id', 'new_datetime'],
      additionalProperties: false,
    },
    handler: rescheduleSession,
  },
  {
    name: 'escalate_to_coach',
    description:
      'Create an escalation task assigned to a student\'s coach when an issue requires human follow-up (such as a mentor change request, scheduling conflict, or personal concern). Required arguments: student_id, reason (non-empty string, max 100 chars), and summary (non-empty description, max 2000 chars). Authorization: caller must be authorized for the student, and the student must have an assigned coach. Logs the escalation task locally in the audit log; does not send external emails or messages.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the student.',
        },
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Short category or reason for escalating to the coach (e.g. "mentor_change").',
        },
        summary: {
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          description: 'Concise summary of the context and requested follow-up.',
        },
      },
      required: ['student_id', 'reason', 'summary'],
      additionalProperties: false,
    },
    handler: escalateToCoach,
  },
  {
    name: 'log_feedback',
    description:
      'Record feedback or a complaint about a student\'s programme experience into the persistent audit log. Required arguments: student_id and text (non-empty string, max 2000 chars). Authorization: caller must be the student, a linked parent, or the student\'s assigned coach. Preserves the feedback text as submitted without sending external notifications.',
    input_schema: {
      type: 'object',
      properties: {
        student_id: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          description: 'Unique identifier of the student.',
        },
        text: {
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          description: 'Feedback or complaint text.',
        },
      },
      required: ['student_id', 'text'],
      additionalProperties: false,
    },
    handler: logFeedback,
  },
];

export function getPublicToolDefinitions() {
  return TOOL_REGISTRY.map(({ name, description, input_schema }) => ({
    name,
    description,
    input_schema,
  }));
}
