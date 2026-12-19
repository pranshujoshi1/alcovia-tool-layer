import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearActionLogs,
  readActionLogs,
  withActionLock,
} from '../core/actionLog.js';
import { formatDate, parseDate } from '../core/time.js';
import {
  cleanCoaches,
  cleanFaqs,
  cleanLogs,
  cleanParents,
  cleanRoadmaps,
  cleanSessions,
  cleanStudents,
} from './clean.js';
import {
  Coach,
  Faq,
  Parent,
  ProgressLog,
  Roadmap,
  Session,
  Student,
} from './models.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');

function readJsonFile(filename) {
  const raw = fs.readFileSync(path.join(DATA_DIR, filename), 'utf8');
  return JSON.parse(raw);
}

export function loadSourceData() {
  return {
    students: cleanStudents(readJsonFile('students.json')),
    parents: cleanParents(readJsonFile('parents.json')),
    coaches: cleanCoaches(readJsonFile('coaches.json')),
    roadmaps: cleanRoadmaps(readJsonFile('roadmaps.json')),
    sessions: cleanSessions(readJsonFile('sessions.json')),
    progressLogs: cleanLogs(readJsonFile('progress_logs.json')),
    faqs: cleanFaqs(readJsonFile('faqs.json')),
  };
}

export async function replayActionLogs(customLogPath) {
  const entries = readActionLogs(customLogPath);

  for (const entry of entries) {
    if (entry.action_type !== 'reschedule_session') {
      continue;
    }
    const newStartRaw = entry.details?.new_start;
    if (!newStartRaw) {
      continue;
    }
    try {
      const startAt = parseDate(newStartRaw);
      await Session.updateOne(
        { session_id: entry.resource_id },
        {
          $set: {
            start: formatDate(startAt),
            start_at: startAt,
          },
        }
      );
    } catch {
      // Skip invalid replay entry without aborting other valid entries
    }
  }
}

export async function seedDatabase({
  force = false,
  replayActions = true,
  logPath,
} = {}) {
  return withActionLock(async () => {
    if (!force) {
      const existingCount = await Student.countDocuments();
      if (existingCount > 0) {
        return { seeded: false };
      }
    }

    await Promise.all([
      Student.deleteMany({}),
      Parent.deleteMany({}),
      Coach.deleteMany({}),
      Roadmap.deleteMany({}),
      Session.deleteMany({}),
      ProgressLog.deleteMany({}),
      Faq.deleteMany({}),
    ]);

    const data = loadSourceData();

    await Promise.all([
      Student.insertMany(data.students),
      Parent.insertMany(data.parents),
      Coach.insertMany(data.coaches),
      Roadmap.insertMany(data.roadmaps),
      Session.insertMany(data.sessions),
      ProgressLog.insertMany(data.progressLogs),
      Faq.insertMany(data.faqs),
    ]);

    if (replayActions) {
      await replayActionLogs(logPath);
    }

    return { seeded: true };
  });
}

export async function resetDatabase(logPath) {
  return withActionLock(async () => {
    await clearActionLogs(logPath);

    await Promise.all([
      Student.deleteMany({}),
      Parent.deleteMany({}),
      Coach.deleteMany({}),
      Roadmap.deleteMany({}),
      Session.deleteMany({}),
      ProgressLog.deleteMany({}),
      Faq.deleteMany({}),
    ]);

    const data = loadSourceData();

    await Promise.all([
      Student.insertMany(data.students),
      Parent.insertMany(data.parents),
      Coach.insertMany(data.coaches),
      Roadmap.insertMany(data.roadmaps),
      Session.insertMany(data.sessions),
      ProgressLog.insertMany(data.progressLogs),
      Faq.insertMany(data.faqs),
    ]);

    return { reset: true };
  });
}
