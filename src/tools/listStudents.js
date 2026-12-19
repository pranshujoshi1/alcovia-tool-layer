import { getAccessibleStudents, validateCaller } from '../core/access.js';
import { listStudentsArgsSchema, validateToolRequest } from '../core/validation.js';

export async function listStudents(rawBody) {
  const { caller_id, role, args } = validateToolRequest(rawBody, listStudentsArgsSchema);
  const caller = await validateCaller(caller_id, role);
  const students = await getAccessibleStudents(caller, args.name);
  return { students };
}
