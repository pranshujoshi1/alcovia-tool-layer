import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { invalidRequestError, needsClarificationError } from './errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const META_PATH = path.resolve(__dirname, '../../data/meta.json');

const IST_OFFSET_MINUTES = 330; // +05:30
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

let cachedMeta = null;

function loadMeta() {
  if (!cachedMeta) {
    const raw = fs.readFileSync(META_PATH, 'utf8');
    cachedMeta = JSON.parse(raw);
  }
  return cachedMeta;
}

export function getTimezone() {
  return loadMeta().timezone || 'Asia/Kolkata';
}

export function getNow() {
  const meta = loadMeta();
  return parseDate(meta.now);
}

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Normalizes a date-only string from YYYY-MM-DD or DD/MM/YYYY to YYYY-MM-DD.
 * Throws invalidRequestError for invalid or ambiguous formats.
 */
export function normalizeDate(value) {
  if (typeof value !== 'string') {
    throw invalidRequestError('Date must be a string in YYYY-MM-DD or DD/MM/YYYY format.');
  }
  const trimmed = value.trim();

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw invalidRequestError(`Invalid calendar date: ${trimmed}`);
    }
    return trimmed;
  }

  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw invalidRequestError(`Invalid calendar date: ${trimmed}`);
    }
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  throw invalidRequestError(`Unsupported or ambiguous date format: ${trimmed}`);
}

/**
 * Parses an ISO 8601 timestamp that includes an explicit timezone (Z or +/-HH:MM).
 * If a valid ISO date/datetime is provided without a timezone, throws needsClarificationError.
 * Otherwise throws invalidRequestError.
 */
export function parseDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw invalidRequestError('Invalid Date instance.');
    }
    return new Date(value.getTime());
  }

  if (typeof value !== 'string') {
    throw invalidRequestError('Timestamp must be an ISO 8601 string with an explicit timezone.');
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw invalidRequestError('Timestamp cannot be empty.');
  }

  // Detect valid ISO datetime or date missing timezone
  const noTzDateTime = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(trimmed);
  if (noTzDateTime) {
    const year = Number(noTzDateTime[1]);
    const month = Number(noTzDateTime[2]);
    const day = Number(noTzDateTime[3]);
    const hour = Number(noTzDateTime[4]);
    const minute = Number(noTzDateTime[5]);
    const second = Number(noTzDateTime[6] ?? 0);
    if (isValidCalendarDate(year, month, day) && hour <= 23 && minute <= 59 && second <= 59) {
      throw needsClarificationError(
        'Timestamp is missing an explicit timezone. Please specify a timezone such as +05:30 or Z.'
      );
    }
    throw invalidRequestError(`Invalid datetime value: ${trimmed}`);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    normalizeDate(trimmed); // validate calendar date
    throw needsClarificationError(
      'Date is missing a time and explicit timezone. Please provide an ISO 8601 timestamp with timezone (e.g. +05:30).'
    );
  }

  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(trimmed);
  if (!fullMatch) {
    throw invalidRequestError(`Invalid timestamp format: ${trimmed}`);
  }

  const year = Number(fullMatch[1]);
  const month = Number(fullMatch[2]);
  const day = Number(fullMatch[3]);
  const hour = Number(fullMatch[4]);
  const minute = Number(fullMatch[5]);
  const second = Number(fullMatch[6] ?? 0);
  const ms = Number((fullMatch[7] ?? '0').padEnd(3, '0'));
  const tz = fullMatch[8];

  if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    throw invalidRequestError(`Invalid datetime value: ${trimmed}`);
  }

  let offsetMs = 0;
  if (tz !== 'Z') {
    const sign = fullMatch[9] === '+' ? 1 : -1;
    const tzHour = Number(fullMatch[10]);
    const tzMin = Number(fullMatch[11]);
    if (tzHour > 14 || tzMin > 59 || (tzHour === 14 && tzMin > 0)) {
      throw invalidRequestError(`Invalid timezone offset in timestamp: ${trimmed}`);
    }
    offsetMs = sign * (tzHour * 60 + tzMin) * 60 * 1000;
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMs;
  const parsed = new Date(utcMs);
  if (Number.isNaN(parsed.getTime())) {
    throw invalidRequestError(`Invalid timestamp: ${trimmed}`);
  }
  return parsed;
}

export function compareDates(a, b) {
  const dateA = a instanceof Date ? a : parseDate(a);
  const dateB = b instanceof Date ? b : parseDate(b);
  return dateA.getTime() - dateB.getTime();
}

export function isUpcoming(value, referenceNow = getNow()) {
  const dt = value instanceof Date ? value : parseDate(value);
  return dt.getTime() >= referenceNow.getTime();
}

export function isPast(value, referenceNow = getNow()) {
  const dt = value instanceof Date ? value : parseDate(value);
  return dt.getTime() < referenceNow.getTime();
}

/**
 * Formats an instant as an ISO 8601 string in Asia/Kolkata (+05:30).
 */
export function formatDate(value) {
  const dt = value instanceof Date ? value : parseDate(value);
  const shifted = new Date(dt.getTime() + IST_OFFSET_MS);
  return `${shifted.toISOString().slice(0, 19)}+05:30`;
}

export function getIstDateString(value) {
  return formatDate(value).slice(0, 10);
}

export function getIstYearMonth(value) {
  return formatDate(value).slice(0, 7);
}
