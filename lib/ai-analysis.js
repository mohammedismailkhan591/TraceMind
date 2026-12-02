export const allowedMimeTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

export const allowedAudioMimeTypes = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'audio/ogg; codecs=opus',
  'audio/webm',
  'audio/webm;codecs=opus',
]);

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

const VALID_DEADLINE_TYPES = [
  'registration',
  'application',
  'submission',
  'examination',
  'interview',
  'payment',
  'renewal',
  'event',
  'other',
];

const MONTH_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const WEEKDAY_MAP = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const NUMBER_WORDS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  thirty: 30,
};

export function normalizeTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return DEFAULT_TIME_ZONE;
  const trimmed = timeZone.trim();
  if (!trimmed) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export function normalizeMimeType(mimeType) {
  if (!mimeType || typeof mimeType !== 'string') return '';
  const base = mimeType.toLowerCase().split(';')[0].trim();
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mp3';
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

export function isAudioMimeType(mimeType) {
  if (!mimeType) return false;
  const normalized = normalizeMimeType(mimeType);
  return allowedAudioMimeTypes.has(normalized) || normalized.startsWith('audio/');
}

export function validateMediaNotMisclassified(fileBase64, declaredMime) {
  if (!fileBase64) return { valid: true };
  const prefix = fileBase64.slice(0, 32);
  const normalized = normalizeMimeType(declaredMime);

  const isPdfBytes = prefix.startsWith('JVBERi');
  const isPngBytes = prefix.startsWith('iVBORw0KGgo');
  const isJpgBytes = prefix.startsWith('/9j/');

  if (isAudioMimeType(normalized)) {
    if (isPdfBytes) {
      return { valid: false, error: 'The uploaded file is a PDF document, not an audio file.' };
    }
    if (isPngBytes || isJpgBytes) {
      return { valid: false, error: 'The uploaded file is an image, not an audio file.' };
    }
  }

  if (normalized === 'application/pdf') {
    if (isPngBytes || isJpgBytes) {
      return { valid: false, error: 'The uploaded file is an image, not a PDF document.' };
    }
  }

  return { valid: true };
}

export function isRetryableModelError(status, providerMessage) {
  if (!status) return true;
  if (status === 401 || status === 403 || status === 413) {
    return false;
  }
  if (status === 400) {
    return /model.*not.*available|not available|unsupported model|not found|unknown model/i.test(providerMessage);
  }
  return true;
}

export function getGeminiModelCandidates() {
  return ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function getZonedDateParts(date, timeZone) {
  const tz = normalizeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const lookup = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = Number(part.value);
    }
  }
  return {
    year: lookup.year,
    month: lookup.month,
    day: lookup.day,
    hour: lookup.hour === 24 ? 0 : lookup.hour,
    minute: lookup.minute,
    second: lookup.second,
    weekday: new Date(Date.UTC(lookup.year, lookup.month - 1, lookup.day)).getUTCDay(),
  };
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

export function buildZonedDeadlineISO(year, month, day, hour, minute, timeZone = DEFAULT_TIME_ZONE) {
  const tz = normalizeTimeZone(timeZone);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const firstPass = getZonedDateParts(new Date(utcGuess), tz);
  const firstAsUtc = Date.UTC(firstPass.year, firstPass.month - 1, firstPass.day, firstPass.hour, firstPass.minute, 0);
  let exactUtcMs = utcGuess - (firstAsUtc - utcGuess);
  const secondPass = getZonedDateParts(new Date(exactUtcMs), tz);
  const secondAsUtc = Date.UTC(secondPass.year, secondPass.month - 1, secondPass.day, secondPass.hour, secondPass.minute, 0);
  exactUtcMs = utcGuess - (secondAsUtc - exactUtcMs);

  const offsetMinutes = Math.round((secondAsUtc - exactUtcMs) / 60000);
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMinutes = Math.abs(offsetMinutes);
  const offsetSuffix = `${sign}${pad2(Math.floor(absMinutes / 60))}:${pad2(absMinutes % 60)}`;
  const date = `${year}-${pad2(month)}-${pad2(day)}`;
  const time = `${pad2(hour)}:${pad2(minute)}`;

  return {
    deadlineISO: `${date}T${time}:00${offsetSuffix}`,
    date,
    time,
  };
}

export function isoToDateTimeLocalInZone(isoString, timeZone = DEFAULT_TIME_ZONE) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const parts = getZonedDateParts(date, timeZone);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function dateTimeLocalInZoneToISO(value, timeZone = DEFAULT_TIME_ZONE) {
  if (!value || typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59) return null;
  return buildZonedDeadlineISO(year, month, day, hour, minute, timeZone).deadlineISO;
}

function parseTimeFragment(snippet) {
  if (!snippet) return { hour: 23, minute: 59, hasExplicitTime: false };

  const amPmMatch = snippet.match(/\b(?:at\s+|by\s+|before\s+|until\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (amPmMatch) {
    let hour = Number(amPmMatch[1]);
    const minute = amPmMatch[2] ? Number(amPmMatch[2]) : 0;
    const isPm = amPmMatch[3].toLowerCase().startsWith('p');
    if (isPm && hour !== 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    return { hour, minute, hasExplicitTime: true };
  }

  const twentyFourMatch = snippet.match(/\b(?:at\s+|by\s+|T)?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/i);
  if (twentyFourMatch) {
    return { hour: Number(twentyFourMatch[1]), minute: Number(twentyFourMatch[2]), hasExplicitTime: true };
  }

  if (/\bnoon\b/i.test(snippet)) return { hour: 12, minute: 0, hasExplicitTime: true };
  if (/\b(?:midnight|end of day|eod)\b/i.test(snippet)) return { hour: 23, minute: 59, hasExplicitTime: true };
  return { hour: 23, minute: 59, hasExplicitTime: false };
}

export function inferDeadlineType(context) {
  const lower = (context || '').toLowerCase();
  if (/\b(regist(?:er|ration)|enroll(?:ment)?|sign[- ]?up)\b/.test(lower)) return 'registration';
  if (/\b(apply|application|internship|job|fellowship|scholarship|grant)\b/.test(lower)) return 'application';
  if (/\b(submit|submission|deliverable|upload|assignment|project|proposal|report|hackathon)\b/.test(lower)) return 'submission';
  if (/\b(exam|examination|quiz|test|midterm|final exam|viva)\b/.test(lower)) return 'examination';
  if (/\b(interview|screening|round)\b/.test(lower)) return 'interview';
  if (/\b(pay|payment|fee|tuition|invoice|bill|due amount)\b/.test(lower)) return 'payment';
  if (/\b(renew|renewal|subscription|license|expiry|expires?)\b/.test(lower)) return 'renewal';
  if (/\b(event|webinar|workshop|conference|meetup|session|summit|talk)\b/.test(lower)) return 'event';
  return 'other';
}

function inferEventName(context, fallback = '') {
  const cleaned = (context || '').replace(/\s+/g, ' ').replace(/^[\s\-•:*]+|[\s.,;:]+$/g, '').trim();
  if (!cleaned) return fallback || 'Detected deadline';
  const trimmedClause = cleaned
    .replace(/\b(?:deadline|due date|last date|ends?|closes?|before|by|until|on|at)\b.*$/i, '')
    .replace(/^(?:remember to|please|note:|important:)\s+/i, '')
    .trim();
  if (trimmedClause.length >= 4 && trimmedClause.length <= 90) return trimmedClause;
  if (fallback) return fallback.slice(0, 90);
  return cleaned.slice(0, 90);
}

function addDaysInCalendar(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function parseNumericToken(token) {
  if (/^\d+$/.test(token)) return Number(token);
  return NUMBER_WORDS[token.toLowerCase()] ?? null;
}

export function resolveDateExpression(expression, options = {}) {
  if (!expression || typeof expression !== 'string') return null;

  const timeZone = normalizeTimeZone(options.timeZone);
  const referenceDate = options.referenceNow ? new Date(options.referenceNow) : new Date();
  const safeRef = Number.isNaN(referenceDate.getTime()) ? new Date() : referenceDate;
  const refParts = getZonedDateParts(safeRef, timeZone);

  const raw = expression.trim();
  const lower = raw.toLowerCase();

  if (/\b(tbd|tba|to be decided|to be announced|coming soon|sometime|eventually|no deadline)\b/i.test(lower)) {
    return null;
  }

  const timeInfo = parseTimeFragment(raw);
  const resolvedType = options.deadlineType || inferDeadlineType(raw);
  const eventName = options.eventName || inferEventName(raw);

  const isoMatch = raw.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (isValidCalendarDate(year, month, day)) {
      const built = buildZonedDeadlineISO(year, month, day, timeInfo.hour, timeInfo.minute, timeZone);
      return {
        id: `iso-${built.date}-${built.time}`,
        deadlineISO: built.deadlineISO,
        date: built.date,
        time: timeInfo.hasExplicitTime ? built.time : null,
        hasExplicitTime: timeInfo.hasExplicitTime,
        eventName,
        deadlineType: resolvedType,
        originalText: raw,
        confidence: timeInfo.hasExplicitTime ? 0.98 : 0.92,
        isConfirmed: true,
        timeZone,
      };
    }
  }

  const dmyMatch = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*,?\s*(\d{4})\b/i);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = MONTH_MAP[dmyMatch[2].toLowerCase()];
    const year = Number(dmyMatch[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      const built = buildZonedDeadlineISO(year, month, day, timeInfo.hour, timeInfo.minute, timeZone);
      return {
        id: `dmy-${built.date}-${built.time}`,
        deadlineISO: built.deadlineISO,
        date: built.date,
        time: timeInfo.hasExplicitTime ? built.time : null,
        hasExplicitTime: timeInfo.hasExplicitTime,
        eventName,
        deadlineType: resolvedType,
        originalText: raw,
        confidence: timeInfo.hasExplicitTime ? 0.98 : 0.92,
        isConfirmed: true,
        timeZone,
      };
    }
  }

  const mdyMatch = raw.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})\b/i);
  if (mdyMatch) {
    const month = MONTH_MAP[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const year = Number(mdyMatch[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      const built = buildZonedDeadlineISO(year, month, day, timeInfo.hour, timeInfo.minute, timeZone);
      return {
        id: `mdy-${built.date}-${built.time}`,
        deadlineISO: built.deadlineISO,
        date: built.date,
        time: timeInfo.hasExplicitTime ? built.time : null,
        hasExplicitTime: timeInfo.hasExplicitTime,
        eventName,
        deadlineType: resolvedType,
        originalText: raw,
        confidence: timeInfo.hasExplicitTime ? 0.98 : 0.92,
        isConfirmed: true,
        timeZone,
      };
    }
  }

  if (/\btomorrow\b/i.test(lower)) {
    const target = addDaysInCalendar(refParts.year, refParts.month, refParts.day, 1);
    const built = buildZonedDeadlineISO(target.year, target.month, target.day, timeInfo.hour, timeInfo.minute, timeZone);
    return {
      id: `tomorrow-${built.date}-${built.time}`,
      deadlineISO: built.deadlineISO,
      date: built.date,
      time: timeInfo.hasExplicitTime ? built.time : null,
      hasExplicitTime: timeInfo.hasExplicitTime,
      eventName,
      deadlineType: resolvedType,
      originalText: raw,
      confidence: 0.93,
      isConfirmed: true,
      timeZone,
    };
  }

  if (/\b(?:today|tonight)\b/i.test(lower)) {
    const built = buildZonedDeadlineISO(refParts.year, refParts.month, refParts.day, timeInfo.hour, timeInfo.minute, timeZone);
    return {
      id: `today-${built.date}-${built.time}`,
      deadlineISO: built.deadlineISO,
      date: built.date,
      time: timeInfo.hasExplicitTime ? built.time : null,
      hasExplicitTime: timeInfo.hasExplicitTime,
      eventName,
      deadlineType: resolvedType,
      originalText: raw,
      confidence: 0.88,
      isConfirmed: true,
      timeZone,
    };
  }

  const withinDaysMatch = lower.match(/\b(?:within|in)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|thirty)\s+(days?|weeks?|hours?)\b/i);
  if (withinDaysMatch) {
    const qty = parseNumericToken(withinDaysMatch[1]);
    const unit = withinDaysMatch[2].toLowerCase();
    if (qty && qty > 0 && qty <= 365) {
      if (unit.startsWith('hour')) {
        const targetDate = new Date(safeRef.getTime() + qty * 60 * 60 * 1000);
        const targetParts = getZonedDateParts(targetDate, timeZone);
        const built = buildZonedDeadlineISO(targetParts.year, targetParts.month, targetParts.day, targetParts.hour, targetParts.minute, timeZone);
        return {
          id: `within-h-${built.date}-${built.time}`,
          deadlineISO: built.deadlineISO,
          date: built.date,
          time: built.time,
          hasExplicitTime: true,
          eventName,
          deadlineType: resolvedType,
          originalText: raw,
          confidence: 0.9,
          isConfirmed: true,
          timeZone,
        };
      }
      const deltaDays = unit.startsWith('week') ? qty * 7 : qty;
      const target = addDaysInCalendar(refParts.year, refParts.month, refParts.day, deltaDays);
      const built = buildZonedDeadlineISO(target.year, target.month, target.day, timeInfo.hour, timeInfo.minute, timeZone);
      return {
        id: `within-d-${built.date}-${built.time}`,
        deadlineISO: built.deadlineISO,
        date: built.date,
        time: timeInfo.hasExplicitTime ? built.time : null,
        hasExplicitTime: timeInfo.hasExplicitTime,
        eventName,
        deadlineType: resolvedType,
        originalText: raw,
        confidence: 0.88,
        isConfirmed: true,
        timeZone,
      };
    }
  }

  if (/\b(?:until|by|before)?\s*(?:the\s+)?end\s+of\s+(?:this\s+|the\s+)?month\b|\beom\b/i.test(lower)) {
    const lastDayDate = new Date(Date.UTC(refParts.year, refParts.month, 0));
    const built = buildZonedDeadlineISO(lastDayDate.getUTCFullYear(), lastDayDate.getUTCMonth() + 1, lastDayDate.getUTCDate(), timeInfo.hour, timeInfo.minute, timeZone);
    return {
      id: `eom-${built.date}-${built.time}`,
      deadlineISO: built.deadlineISO,
      date: built.date,
      time: timeInfo.hasExplicitTime ? built.time : null,
      hasExplicitTime: timeInfo.hasExplicitTime,
      eventName,
      deadlineType: resolvedType,
      originalText: raw,
      confidence: 0.9,
      isConfirmed: true,
      timeZone,
    };
  }

  const weekdayMatch = lower.match(/\b(next|this)\s+(sunday|sun|monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat)\b/i);
  if (weekdayMatch) {
    const modifier = weekdayMatch[1].toLowerCase();
    const targetDay = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
    if (typeof targetDay === 'number') {
      let delta = (targetDay - refParts.weekday + 7) % 7;
      if (modifier === 'next' && delta === 0) delta = 7;
      const target = addDaysInCalendar(refParts.year, refParts.month, refParts.day, delta);
      const built = buildZonedDeadlineISO(target.year, target.month, target.day, timeInfo.hour, timeInfo.minute, timeZone);
      return {
        id: `weekday-${built.date}-${built.time}`,
        deadlineISO: built.deadlineISO,
        date: built.date,
        time: timeInfo.hasExplicitTime ? built.time : null,
        hasExplicitTime: timeInfo.hasExplicitTime,
        eventName,
        deadlineType: resolvedType,
        originalText: raw,
        confidence: modifier === 'next' ? 0.84 : 0.86,
        isConfirmed: true,
        timeZone,
      };
    }
  }

  const partialMdy = raw.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i);
  const partialDmy = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
  if (partialMdy || partialDmy) {
    const month = partialMdy ? MONTH_MAP[partialMdy[1].toLowerCase()] : MONTH_MAP[partialDmy[2].toLowerCase()];
    const day = partialMdy ? Number(partialMdy[2]) : Number(partialDmy[1]);
    if (month) {
      let year = refParts.year;
      if (month < refParts.month || (month === refParts.month && day < refParts.day)) {
        year += 1;
      }
      if (isValidCalendarDate(year, month, day)) {
        const built = buildZonedDeadlineISO(year, month, day, timeInfo.hour, timeInfo.minute, timeZone);
        return {
          id: `partial-${built.date}-${built.time}`,
          deadlineISO: built.deadlineISO,
          date: built.date,
          time: timeInfo.hasExplicitTime ? built.time : null,
          hasExplicitTime: timeInfo.hasExplicitTime,
          eventName,
          deadlineType: resolvedType,
          originalText: raw,
          confidence: 0.74,
          isConfirmed: false,
          reason: 'Year was not explicitly specified in the source text; please confirm before saving.',
          timeZone,
        };
      }
    }
  }

  return null;
}

function deduplicateDeadlines(items) {
  const byKey = new Map();
  for (const item of items) {
    const parsedTime = Date.parse(item.deadlineISO);
    if (Number.isNaN(parsedTime)) continue;
    const minuteBucket = Math.round(parsedTime / 60000);
    const key = `${minuteBucket}:${item.date}`;
    const existing = byKey.get(key);
    if (
      !existing ||
      (item.isConfirmed && !existing.isConfirmed) ||
      item.confidence > existing.confidence ||
      (item.hasExplicitTime && !existing.hasExplicitTime)
    ) {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if (a.isConfirmed !== b.isConfirmed) return a.isConfirmed ? -1 : 1;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return Date.parse(a.deadlineISO) - Date.parse(b.deadlineISO);
  });
}

export function extractSmartDeadlines(sourceText, options = {}) {
  if (!sourceText || typeof sourceText !== 'string') return [];

  const timeZone = normalizeTimeZone(options.timeZone);
  const referenceNow = options.referenceNow ?? new Date();
  const candidates = [];

  const segments = sourceText
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4 && s.length <= 400);

  const patterns = [
    /\b\d{4}-\d{2}-\d{2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?)?\b/gi,
    /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*,?\s*\d{4}(?:\s*,?\s*(?:at\s+)?(?:1[0-2]|0?[1-9]|\d{2}):?[0-5]?\d?\s*(?:a\.?m\.?|p\.?m\.?)?|\s*(?:noon|midnight|eod))?/gi,
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?\s*,?\s*\d{4}(?:\s*,?\s*(?:at\s+)?(?:1[0-2]|0?[1-9]|\d{2}):?[0-5]?\d?\s*(?:a\.?m\.?|p\.?m\.?)?|\s*(?:noon|midnight|eod))?/gi,
    /\b(?:before|by|until|on)?\s*(?:tomorrow|today|tonight)(?:\s+(?:at|by|before)?\s*(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|noon|midnight|eod))?\b/gi,
    /\b(?:before|by|until|on)?\s*(?:next|this)\s+(?:sunday|sun|monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat)(?:\s+(?:at|by|before)?\s*(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|noon|midnight|eod))?\b/gi,
    /\b(?:within|in)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|thirty)\s+(?:days?|weeks?|hours?)\b/gi,
    /\b(?:until|by|before)?\s*(?:the\s+)?end\s+of\s+(?:this\s+|the\s+)?month\b/gi,
    /\b(?:before|by|until|on)\s+(?:(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))(?:\s*(?:at|by)?\s*(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|noon|midnight|eod))?\b/gi,
  ];

  for (const segment of segments) {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(segment)) !== null) {
        const snippet = match[0].trim();
        const trailing = segment.slice(match.index + match[0].length, match.index + match[0].length + 28);
        const trailingTime = trailing.match(/^\s*,?\s*(?:at|by)?\s*((?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)|(?:[01]?\d|2[0-3]):[0-5]\d|noon|midnight|eod)\b/i);
        const fullExpression = trailingTime ? `${snippet} ${trailingTime[1]}` : snippet;

        const resolved = resolveDateExpression(fullExpression, {
          referenceNow,
          timeZone,
          eventName: inferEventName(segment, options.fallbackTitle),
          deadlineType: inferDeadlineType(segment),
        });

        if (resolved) {
          resolved.originalText = fullExpression.trim();
          candidates.push(resolved);
        }
      }
    }
  }

  return deduplicateDeadlines(candidates);
}

export function buildAnalysisPrompt({ captureType, text, link, linkContent, fileBase64, mimeType, timeZone, referenceNow }) {
  const normalizedCaptureType = typeof captureType === 'string' ? captureType : 'text';
  const primaryText = typeof text === 'string' ? text : '';
  const primaryLink = typeof link === 'string' ? link : '';
  const pageText = typeof linkContent === 'string' ? linkContent : '';
  const hasAudio = normalizedCaptureType === 'voice' || isAudioMimeType(mimeType);
  const tz = normalizeTimeZone(timeZone);
  const refDate = referenceNow ? new Date(referenceNow) : new Date();
  const safeRef = Number.isNaN(refDate.getTime()) ? new Date() : refDate;

  return `You are TraceMind, a careful personal information organizer.
Reference timestamp (UTC): ${safeRef.toISOString()}
User timezone (IANA): ${tz}
Analyze the provided content and return ONLY valid JSON with this shape:
{"title":"short recognizable title","category":"one of Tech, Hackathons, Jobs, Courses, Events, Articles, Scholarships, Messages, Other","summary":"2-4 concise sentences grounded in the supplied content","extractedText":"important source text, key facts, names, amounts, dates and instructions; concise but useful","deadlineISO":null,"deadlines":[],"tags":["tag1","tag2"],"isImportant":false}
Rules: Never invent facts. If no deadline is clearly stated, deadlineISO must be null and deadlines must be []. Resolve relative expressions like Tomorrow, Next Monday, Within 3 days, or Until the end of this month using timezone ${tz}. If a date has no year (such as Before December 15) or is ambiguous, do not assume it is confirmed (set isConfirmed: false). If only a URL is supplied without page content, do not pretend you opened it: create a cautious title based on the URL and state in summary that the page content has not been imported yet. Category must be one of the exact options. Return JSON only.
${hasAudio ? 'Important: If the input contains spoken audio, transcribe the spoken content as faithfully as possible before summarizing it. Capture type is voice/audio.' : ''}
Capture type: ${normalizedCaptureType}
URL (if supplied): ${primaryLink || 'none'}
Webpage content (if fetched): ${pageText || 'none'}
User text (if supplied): ${primaryText || 'none'}
Audio metadata (if supplied): ${mimeType || 'none'}
`.trim();
}

function normalizeCandidateDeadline(rawItem, timeZone, referenceNow, fallbackTitle) {
  if (!rawItem || typeof rawItem !== 'object') return null;

  const originalText = typeof rawItem.originalText === 'string' ? rawItem.originalText.trim().slice(0, 300) : '';
  const eventName = typeof rawItem.eventName === 'string' && rawItem.eventName.trim()
    ? rawItem.eventName.trim().slice(0, 140)
    : fallbackTitle || 'Detected deadline';
  const deadlineType = typeof rawItem.deadlineType === 'string' && VALID_DEADLINE_TYPES.includes(rawItem.deadlineType)
    ? rawItem.deadlineType
    : inferDeadlineType(`${eventName} ${originalText}`);
  const reason = typeof rawItem.reason === 'string' && rawItem.reason.trim()
    ? rawItem.reason.trim().slice(0, 240)
    : undefined;

  const resolvedFromText = originalText
    ? resolveDateExpression(originalText, { referenceNow, timeZone, eventName, deadlineType })
    : null;

  let deadlineISO = typeof rawItem.deadlineISO === 'string' && !Number.isNaN(Date.parse(rawItem.deadlineISO))
    ? rawItem.deadlineISO
    : null;

  if (!deadlineISO && typeof rawItem.date === 'string') {
    const dateMatch = rawItem.date.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateMatch) {
      const timeMatch = typeof rawItem.time === 'string'
        ? rawItem.time.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
        : null;
      const hour = timeMatch ? Number(timeMatch[1]) : 23;
      const minute = timeMatch ? Number(timeMatch[2]) : 59;
      deadlineISO = buildZonedDeadlineISO(Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3]), hour, minute, timeZone).deadlineISO;
    }
  }

  if (resolvedFromText) {
    if (!deadlineISO || !resolvedFromText.isConfirmed || resolvedFromText.hasExplicitTime) {
      deadlineISO = resolvedFromText.deadlineISO;
    }
  }

  if (!deadlineISO) return null;
  const parsedDate = new Date(deadlineISO);
  if (Number.isNaN(parsedDate.getTime())) return null;

  const parts = getZonedDateParts(parsedDate, timeZone);
  const formattedDate = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  const formattedTime = `${pad2(parts.hour)}:${pad2(parts.minute)}`;
  const hasExplicitTime = typeof rawItem.hasExplicitTime === 'boolean'
    ? rawItem.hasExplicitTime
    : typeof rawItem.time === 'string' && rawItem.time.trim().length > 0
      ? true
      : resolvedFromText?.hasExplicitTime ?? false;
  const isConfirmed = rawItem.isConfirmed === false || resolvedFromText?.isConfirmed === false ? false : true;
  const rawConfidence = typeof rawItem.confidence === 'number' && Number.isFinite(rawItem.confidence)
    ? rawItem.confidence
    : resolvedFromText?.confidence ?? (isConfirmed ? 0.85 : 0.65);

  return {
    id: `ai-${formattedDate}-${formattedTime}-${deadlineType}`,
    deadlineISO,
    date: formattedDate,
    time: hasExplicitTime ? formattedTime : null,
    hasExplicitTime,
    eventName,
    deadlineType,
    originalText: originalText || `${formattedDate}${hasExplicitTime ? ` ${formattedTime}` : ''}`,
    confidence: Math.max(0, Math.min(1, Number(rawConfidence.toFixed(2)))),
    isConfirmed,
    reason: reason ?? resolvedFromText?.reason,
    timeZone,
  };
}

export function normalizeAnalysisResult(result = {}, options = {}) {
  const categories = ['Tech', 'Hackathons', 'Jobs', 'Courses', 'Events', 'Articles', 'Scholarships', 'Messages', 'Other'];
  const timeZone = normalizeTimeZone(options.timeZone);
  const referenceNow = options.referenceNow ?? new Date();
  const title = typeof result.title === 'string' && result.title.trim() ? result.title.slice(0, 180) : 'Saved memory';
  const category = typeof result.category === 'string' && categories.includes(result.category) ? result.category : 'Other';
  const summary = typeof result.summary === 'string' ? result.summary.slice(0, 2000) : '';
  const extractedText = typeof result.extractedText === 'string' ? result.extractedText.slice(0, 12000) : '';
  const transcript = typeof result.transcript === 'string' ? result.transcript.slice(0, 30000) : '';
  const rawDeadlineISO = typeof result.deadlineISO === 'string' && !Number.isNaN(Date.parse(result.deadlineISO)) ? result.deadlineISO : null;

  const collectedDeadlines = [];
  if (Array.isArray(result.deadlines)) {
    for (const candidate of result.deadlines) {
      const normalized = normalizeCandidateDeadline(candidate, timeZone, referenceNow, title);
      if (normalized) collectedDeadlines.push(normalized);
    }
  }

  if (collectedDeadlines.length === 0 && rawDeadlineISO) {
    const parsedDate = new Date(rawDeadlineISO);
    const parts = getZonedDateParts(parsedDate, timeZone);
    const formattedDate = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
    const formattedTime = `${pad2(parts.hour)}:${pad2(parts.minute)}`;
    const hasExplicitTime = !(parts.hour === 0 && parts.minute === 0 && rawDeadlineISO.endsWith('T00:00:00Z'));
    collectedDeadlines.push({
      id: `primary-${formattedDate}-${formattedTime}`,
      deadlineISO: rawDeadlineISO,
      date: formattedDate,
      time: hasExplicitTime ? formattedTime : null,
      hasExplicitTime,
      eventName: title,
      deadlineType: inferDeadlineType(`${title} ${summary}`),
      originalText: formattedDate,
      confidence: 0.9,
      isConfirmed: true,
      timeZone,
    });
  }

  const deterministicCorpus = [...(options.sourceTexts ?? []), extractedText, transcript]
    .filter((chunk) => typeof chunk === 'string' && chunk.trim().length > 0)
    .join('\n');

  if (deterministicCorpus) {
    collectedDeadlines.push(...extractSmartDeadlines(deterministicCorpus, { referenceNow, timeZone, fallbackTitle: title }));
  }

  const deadlines = deduplicateDeadlines(collectedDeadlines);
  const primaryConfirmed = deadlines.find((item) => item.isConfirmed) ?? null;
  const deadlineISO = primaryConfirmed?.deadlineISO ?? (rawDeadlineISO && (!deadlines.length || deadlines[0].isConfirmed) ? rawDeadlineISO : null);
  const deadlineDetectionStatus = primaryConfirmed || deadlineISO
    ? 'detected'
    : deadlines.length > 0
      ? 'needs_confirmation'
      : 'none';

  const tags = Array.isArray(result.tags)
    ? result.tags.filter((tag) => typeof tag === 'string').slice(0, 8)
    : [];
  const actionItems = Array.isArray(result.actionItems)
    ? result.actionItems.filter((item) => typeof item === 'string').slice(0, 15)
    : [];

  return {
    title,
    category,
    summary,
    extractedText,
    transcript,
    deadlineISO,
    deadlines,
    deadlineDetectionStatus,
    timeZone,
    tags,
    actionItems,
    isImportant: result.isImportant === true,
  };
}
