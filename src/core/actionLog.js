import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDate, getIstYearMonth, getNow, parseDate } from './time.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ACTION_LOG_PATH = path.resolve(__dirname, '../../actions_log.jsonl');

let lockQueue = Promise.resolve();

/**
 * Serializes critical action and reset operations to prevent race conditions
 * on monthly limits, scheduling conflicts, and JSONL file appends.
 */
export function withActionLock(fn) {
  const run = lockQueue.then(() => fn());
  lockQueue = run.catch(() => { });
  return run;
}

export function getActionLogPath(customPath) {
  return customPath || process.env.ACTIONS_LOG_PATH || DEFAULT_ACTION_LOG_PATH;
}

function isValidActionEntry(entry) {
  return (
    entry &&
    typeof entry === 'object' &&
    !Array.isArray(entry) &&
    typeof entry.action_id === 'string' &&
    typeof entry.action_type === 'string' &&
    typeof entry.caller_id === 'string' &&
    typeof entry.role === 'string' &&
    typeof entry.student_id === 'string' &&
    typeof entry.resource_id === 'string' &&
    typeof entry.timestamp === 'string'
  );
}

export function readActionLogs(customPath) {
  const logPath = getActionLogPath(customPath);
  if (!fs.existsSync(logPath)) {
    return [];
  }

  const content = fs.readFileSync(logPath, 'utf8');
  if (!content.trim()) {
    return [];
  }

  const entries = [];
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (isValidActionEntry(parsed)) {
        entries.push(parsed);
      }
    } catch {
      // Skip malformed historical lines without corrupting valid records
    }
  }
  return entries;
}

export async function appendActionLog(entryInput, customPath) {
  const logPath = getActionLogPath(customPath);
  const now = getNow();
  const entry = {
    action_id: entryInput.action_id || `ACT-${crypto.randomUUID()}`,
    action_type: entryInput.action_type,
    caller_id: entryInput.caller_id,
    role: entryInput.role,
    student_id: entryInput.student_id,
    resource_id: entryInput.resource_id,
    details: entryInput.details ?? {},
    timestamp: entryInput.timestamp || formatDate(now),
  };

  if (!isValidActionEntry(entry)) {
    throw new Error('Cannot append malformed action log entry.');
  }

  await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
  await fs.promises.appendFile(logPath, `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

export async function clearActionLogs(customPath) {
  const logPath = getActionLogPath(customPath);
  await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
  await fs.promises.writeFile(logPath, '', 'utf8');
}

export function countMonthlyReschedules(studentId, yearMonth, customPath) {
  const entries = readActionLogs(customPath);
  let count = 0;

  for (const entry of entries) {
    if (entry.action_type !== 'reschedule_session' || entry.student_id !== studentId) {
      continue;
    }
    try {
      const entryMonth = getIstYearMonth(parseDate(entry.timestamp));
      if (entryMonth === yearMonth) {
        count += 1;
      }
    } catch {
      // Ignore entries with unparseable timestamps
    }
  }

  return count;
}

export function nextSequentialResourceId(prefix, actionType, customPath) {
  const entries = readActionLogs(customPath).filter((e) => e.action_type === actionType);
  const used = new Set(entries.map((e) => e.resource_id));
  let index = entries.length + 1;
  while (used.has(`${prefix}-${String(index).padStart(4, '0')}`)) {
    index += 1;
  }
  return `${prefix}-${String(index).padStart(4, '0')}`;
}
