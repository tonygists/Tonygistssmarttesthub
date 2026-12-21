export interface GreetingTimeSnapshot {
  greeting: 'Good Morning' | 'Good Afternoon' | 'Good Evening';
  fullDate: string;
  timeText: string;
  timezoneAbbr: string;
  utcOffsetLabel: string;
  timezoneDisplay: string;
  ianaTimeZone: string;
  hour24: number;
}

const HONORIFIC_PREFIXES = new Set([
  'mr',
  'mr.',
  'mrs',
  'mrs.',
  'ms',
  'ms.',
  'miss',
  'dr',
  'dr.',
  'prof',
  'prof.',
  'engr',
  'engr.',
  'rev',
  'rev.',
  'pastor',
  'chief',
  'alhaji',
  'hajia',
  'mallam',
  'hon',
  'hon.'
]);

const KNOWN_TZ_ABBR_OVERRIDES: Record<string, (offsetMinutes: number) => string> = {
  'Africa/Lagos': () => 'WAT',
  'Africa/Abuja': () => 'WAT',
  'Africa/Accra': () => 'GMT',
  'Africa/Nairobi': () => 'EAT',
  'Africa/Johannesburg': () => 'SAST',
  'Africa/Cairo': (off) => (off === 180 ? 'EEST' : 'EET'),
  'Europe/London': (off) => (off === 60 ? 'BST' : 'GMT'),
  'Europe/Dublin': (off) => (off === 60 ? 'IST' : 'GMT'),
  'Europe/Paris': (off) => (off === 120 ? 'CEST' : 'CET'),
  'Europe/Berlin': (off) => (off === 120 ? 'CEST' : 'CET'),
  'Europe/Madrid': (off) => (off === 120 ? 'CEST' : 'CET'),
  'Europe/Rome': (off) => (off === 120 ? 'CEST' : 'CET'),
  'Europe/Amsterdam': (off) => (off === 120 ? 'CEST' : 'CET'),
  'America/New_York': (off) => (off === -240 ? 'EDT' : 'EST'),
  'America/Toronto': (off) => (off === -240 ? 'EDT' : 'EST'),
  'America/Chicago': (off) => (off === -300 ? 'CDT' : 'CST'),
  'America/Denver': (off) => (off === -360 ? 'MDT' : 'MST'),
  'America/Los_Angeles': (off) => (off === -420 ? 'PDT' : 'PST'),
  'Asia/Dubai': () => 'GST',
  'Asia/Kolkata': () => 'IST',
  'Asia/Calcutta': () => 'IST',
  'Asia/Singapore': () => 'SGT',
  'Asia/Tokyo': () => 'JST',
  'Australia/Sydney': (off) => (off === 660 ? 'AEDT' : 'AEST'),
  UTC: () => 'UTC',
  'Etc/UTC': () => 'UTC'
};

/**
 * Extracts a clean first name from an authenticated user's profile display name.
 * Falls back gracefully when the profile name is absent, email-like, or blank.
 */
export function extractFirstName(rawName?: string | null, fallbackName?: string): string {
  const cleaned = String(rawName || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.includes('@')) {
    return (fallbackName || '').trim();
  }

  const tokens = cleaned
    .split(' ')
    .map((t) => t.replace(/^[,.;:!?]+|[,.;:!?]+$/g, '').trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return (fallbackName || '').trim();
  }

  let candidate = tokens[0];
  if (tokens.length > 1 && HONORIFIC_PREFIXES.has(candidate.toLowerCase())) {
    candidate = tokens[1];
  }

  // Handle "LAST, First" formatting cleanly
  if (cleaned.includes(',') && tokens.length >= 2) {
    const afterComma = cleaned.split(',')[1]?.trim().split(/\s+/)[0];
    if (afterComma) {
      candidate = afterComma.replace(/^[,.;:!?]+|[,.;:!?]+$/g, '').trim();
    }
  }

  if (!candidate) {
    return (fallbackName || '').trim();
  }

  // Preserve normal mixed casing; convert ALL-CAPS or all-lowercase single words to Title Case
  const isAllUpper = candidate === candidate.toUpperCase() && candidate.length > 1;
  const isAllLower = candidate === candidate.toLowerCase() && candidate.length > 1;
  if (isAllUpper || isAllLower) {
    return candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
  }
  return candidate;
}

/**
 * Resolves the active local IANA timezone safely across browsers and SSR.
 */
export function detectLocalTimeZone(explicitTimeZone?: string): string {
  if (explicitTimeZone && explicitTimeZone.trim()) {
    return explicitTimeZone.trim();
  }
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected && detected.trim()) return detected;
  } catch {
    // Fallback below
  }
  return 'UTC';
}

/**
 * Computes the UTC offset in minutes for a specific instant inside the target IANA timezone.
 * Positive values represent zones east of UTC (e.g., Africa/Lagos WAT => +60).
 */
export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const parts = dtf.formatToParts(date);
    const map: Record<string, number> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = parseInt(part.value, 10);
      }
    }
    const hour = map.hour === 24 ? 0 : map.hour;
    const asUtcMs = Date.UTC(
      map.year,
      (map.month || 1) - 1,
      map.day || 1,
      hour || 0,
      map.minute || 0,
      map.second || 0
    );
    const roundedNowMs = Math.floor(date.getTime() / 1000) * 1000;
    return Math.round((asUtcMs - roundedNowMs) / 60000);
  } catch {
    return -date.getTimezoneOffset();
  }
}

export function formatUtcOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(mins).padStart(2, '0')}`;
}

export function resolveTimeZoneAbbreviation(date: Date, timeZone: string, offsetMinutes: number): string {
  const override = KNOWN_TZ_ABBR_OVERRIDES[timeZone];
  if (override) return override(offsetMinutes);

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short'
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() || '';
    if (tzPart && !/^GMT[+-]/i.test(tzPart) && !/^UTC[+-]/i.test(tzPart)) {
      return tzPart;
    }
  } catch {
    // Fallback below
  }

  // Fallback for zones returning numeric GMT+X offsets (e.g., Lagos => WAT)
  if (timeZone.startsWith('Africa/') && offsetMinutes === 60) return 'WAT';
  const fallbackName = timeZone.split('/').pop()?.replace(/_/g, ' ') || '';
  return fallbackName || 'LOCAL';
}

export function getGreetingForHour(hour24: number): 'Good Morning' | 'Good Afternoon' | 'Good Evening' {
  if (hour24 >= 0 && hour24 < 12) return 'Good Morning';
  if (hour24 >= 12 && hour24 < 17) return 'Good Afternoon';
  return 'Good Evening';
}

/**
 * Produces a complete, independent dashboard greeting/date/clock/timezone snapshot
 * using the supplied Date and target timezone (never touches examination timers).
 */
export function buildGreetingTimeSnapshot(date: Date = new Date(), explicitTimeZone?: string): GreetingTimeSnapshot {
  const ianaTimeZone = detectLocalTimeZone(explicitTimeZone);

  let hour24 = date.getHours();
  try {
    const hourParts = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTimeZone,
      hour: 'numeric',
      hourCycle: 'h23'
    }).formatToParts(date);
    const parsedHour = parseInt(hourParts.find((p) => p.type === 'hour')?.value || '', 10);
    if (Number.isFinite(parsedHour)) {
      hour24 = parsedHour === 24 ? 0 : parsedHour;
    }
  } catch {
    hour24 = date.getHours();
  }

  const greeting = getGreetingForHour(hour24);

  let fullDate = '';
  try {
    fullDate = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTimeZone,
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    }).format(date);
  } catch {
    fullDate = date.toDateString();
  }

  let timeText = '';
  try {
    timeText = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTimeZone,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(date);
  } catch {
    timeText = date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  }

  const offsetMinutes = getTimeZoneOffsetMinutes(date, ianaTimeZone);
  const utcOffsetLabel = formatUtcOffsetLabel(offsetMinutes);
  const timezoneAbbr = resolveTimeZoneAbbreviation(date, ianaTimeZone, offsetMinutes);
  const timezoneDisplay = `${timezoneAbbr} (${utcOffsetLabel})`;

  return {
    greeting,
    fullDate,
    timeText,
    timezoneAbbr,
    utcOffsetLabel,
    timezoneDisplay,
    ianaTimeZone,
    hour24
  };
}
