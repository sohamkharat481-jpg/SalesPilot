export const SUPPORTED_TIMEZONES = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST - UTC+05:30)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT - UTC-05:00/04:00)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT - UTC-08:00/07:00)' },
  { value: 'America/Chicago', label: 'America/Chicago (CST/CDT - UTC-06:00/05:00)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST - UTC+00:00/01:00)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (CET/CEST - UTC+01:00/02:00)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST - UTC+04:00)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT - UTC+08:00)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST - UTC+09:00)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT - UTC+10:00/11:00)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' }
];

/**
 * Computes offset in minutes from UTC for a timezone at a given date
 */
export function getTimezoneOffsetMinutes(timezone: string = 'Asia/Kolkata', date: Date = new Date()): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const parts = formatter.formatToParts(date);
    const partMap: Record<string, string> = {};
    for (const p of parts) {
      partMap[p.type] = p.value;
    }
    const year = parseInt(partMap.year, 10);
    const month = parseInt(partMap.month, 10) - 1;
    const day = parseInt(partMap.day, 10);
    const hour = parseInt(partMap.hour, 10) % 24;
    const minute = parseInt(partMap.minute, 10);
    const second = parseInt(partMap.second, 10);

    const asUtc = Date.UTC(year, month, day, hour, minute, second);
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch (e) {
    if (timezone.includes('Kolkata') || timezone.includes('Calcutta') || timezone.includes('IST')) {
      return 330;
    }
    if (timezone.includes('Dubai')) return 240;
    if (timezone.includes('Singapore')) return 480;
    if (timezone.includes('Tokyo')) return 540;
    if (timezone.includes('London')) return 0;
    if (timezone.includes('New_York')) return -300;
    if (timezone.includes('Los_Angeles')) return -480;
    return 0;
  }
}

/**
 * Safely parses local wall-clock date and time in a specified timezone to UTC Date
 */
export function parseLocalDateTimeToUtc(
  dateStr: string,
  timeStr: string = '10:00',
  timezone: string = 'Asia/Kolkata'
): Date {
  if (!dateStr) return new Date();

  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const [hourStr, minuteStr] = (timeStr || '10:00').split(':');

  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10) - 1;
  const day = parseInt(dayStr, 10);
  const hour = parseInt(hourStr || '10', 10);
  const minute = parseInt(minuteStr || '0', 10);

  // Naive UTC representation
  const naiveUtc = new Date(Date.UTC(year, month, day, hour, minute, 0));
  const offsetMinutes = getTimezoneOffsetMinutes(timezone, naiveUtc);

  // Adjust for timezone offset
  return new Date(naiveUtc.getTime() - offsetMinutes * 60000);
}

/**
 * Formats a UTC ISO string to display in local wall-clock time
 */
export function formatUtcToLocal(
  utcDateOrIso: Date | string,
  timezone: string = 'Asia/Kolkata',
  formatOptions?: Intl.DateTimeFormatOptions
): string {
  try {
    const d = typeof utcDateOrIso === 'string' ? new Date(utcDateOrIso) : utcDateOrIso;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
      ...formatOptions
    }).format(d);
  } catch (e) {
    const d = typeof utcDateOrIso === 'string' ? new Date(utcDateOrIso) : utcDateOrIso;
    return d.toISOString();
  }
}
