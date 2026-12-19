import { Coach, Parent, Student } from '../db/models.js';
import { normalizeId } from '../db/clean.js';
import { forbiddenError, invalidRequestError, notFoundError } from './errors.js';

const STUDENT_PROJECTION = {
  _id: 0,
  student_id: 1,
  name: 1,
  grade: 1,
  coach_id: 1,
  status: 1,
};

export function projectStudent(student) {
  return {
    student_id: student.student_id,
    name: student.name,
    grade: student.grade,
    coach_id: student.coach_id,
    status: student.status,
  };
}

/**
 * Validates that caller_id exists and belongs to the claimed role.
 */
export async function validateCaller(rawCallerId, role) {
  const callerId = normalizeId(rawCallerId);
  if (!callerId) {
    throw invalidRequestError('caller_id is required.');
  }

  const [student, parent, coach] = await Promise.all([
    Student.findOne({ student_id: callerId }).lean(),
    Parent.findOne({ parent_id: callerId }).lean(),
    Coach.findOne({ coach_id: callerId }).lean(),
  ]);

  if (role === 'teen') {
    if (student) {
      return { id: callerId, role: 'teen', student_ids: [student.student_id] };
    }
    if (parent || coach) {
      throw forbiddenError('Caller identity does not belong to the teen role.');
    }
    throw forbiddenError('Caller identity could not be verified.');
  }

  if (role === 'parent') {
    if (parent) {
      return { id: callerId, role: 'parent', student_ids: parent.student_ids || [] };
    }
    if (student || coach) {
      throw forbiddenError('Caller identity does not belong to the parent role.');
    }
    throw forbiddenError('Caller identity could not be verified.');
  }

  if (role === 'coach') {
    if (coach) {
      return { id: callerId, role: 'coach', student_ids: coach.student_ids || [] };
    }
    if (student || parent) {
      throw forbiddenError('Caller identity does not belong to the coach role.');
    }
    throw forbiddenError('Caller identity could not be verified.');
  }

  throw invalidRequestError(`Unsupported role: ${role}`);
}

export function canAccessStudent(caller, student) {
  if (!caller || !student) {
    return false;
  }

  if (caller.role === 'teen') {
    return student.student_id === caller.id;
  }

  if (caller.role === 'parent') {
    return (
      Array.isArray(caller.student_ids) &&
      caller.student_ids.includes(student.student_id) &&
      Array.isArray(student.parent_ids) &&
      student.parent_ids.includes(caller.id)
    );
  }

  if (caller.role === 'coach') {
    return (
      Array.isArray(caller.student_ids) &&
      caller.student_ids.includes(student.student_id) &&
      student.coach_id === caller.id
    );
  }

  return false;
}

export async function getAuthorizedStudent(caller, rawStudentId) {
  const studentId = normalizeId(rawStudentId);
  if (!studentId) {
    throw invalidRequestError('student_id is required.');
  }

  const student = await Student.findOne({ student_id: studentId }).lean();
  if (!student) {
    throw notFoundError(`Student ${studentId} was not found.`);
  }

  if (!canAccessStudent(caller, student)) {
    throw forbiddenError('You are not authorized to access this student\'s information.');
  }

  return student;
}

export async function validateResourceOwnership(caller, rawStudentId) {
  return getAuthorizedStudent(caller, rawStudentId);
}

export async function getAccessibleStudents(caller, nameFilter) {
  let query;

  if (caller.role === 'teen') {
    query = { student_id: caller.id };
  } else if (caller.role === 'parent') {
    query = { student_id: { $in: caller.student_ids }, parent_ids: caller.id };
  } else if (caller.role === 'coach') {
    query = { student_id: { $in: caller.student_ids }, coach_id: caller.id };
  } else {
    throw invalidRequestError(`Unsupported role: ${caller.role}`);
  }

  const students = await Student.find(query, STUDENT_PROJECTION)
    .sort({ student_id: 1 })
    .lean();

  const normalizedFilter =
    typeof nameFilter === 'string'
      ? nameFilter.trim().replace(/\s+/g, ' ').toLowerCase()
      : '';

  const filtered = normalizedFilter
    ? students.filter((s) => s.name.toLowerCase().includes(normalizedFilter))
    : students;

  return filtered.map(projectStudent);
}
