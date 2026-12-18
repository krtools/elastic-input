const DATE_FORMATS = [
  /^\d{4}-\d{2}-\d{2}$/,                    // 2024-01-15
  /^\d{4}\/\d{2}\/\d{2}$/,                  // 2024/01/15
  /^\d{2}\/\d{2}\/\d{4}$/,                  // 01/15/2024
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,  // ISO 8601
  /^now(\/[dhms])?$/i,                        // now, now/d (rounding)
  /^now[+-]\d+[dhms](\/[dhms])?$/i,          // now-7d, now+1h, now-1d/d
];

/** A real date object: not null or undefined, and not an Invalid Date. */
export function isRealDate(date: unknown): date is Date {
  return !!date && typeof (date as Date).getTime === 'function' && !isNaN((date as Date).getTime());
}

/** True when the numbers name a day that exists. */
function isCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** The year, month and day of a value in one of the numeric shapes; `NN/NN/NNNN` reads month first. */
function numericDate(value: string): [number, number, number] | null {
  const ymd = value.match(/^(\d{4})-(\d{2})-(\d{2})(?=$|T)/) || value.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (ymd) return [+ymd[1], +ymd[2], +ymd[3]];
  const mdy = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return mdy ? [+mdy[3], +mdy[1], +mdy[2]] : null;
}

export function isValidDateString(value: string): boolean {
  // A numeric date is judged by its numbers: Date.parse would roll 02/31 over into March
  const date = numericDate(value);
  if (date && !isCalendarDate(date[0], date[1], date[2])) return false;
  for (const fmt of DATE_FORMATS) {
    if (fmt.test(value)) return true;
  }
  const parsed = Date.parse(value);
  return !isNaN(parsed);
}

export function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDate(value: string): Date | null {
  if (/^now$/i.test(value)) return new Date();

  const relMatch = value.match(/^now([+-])(\d+)([dhms])$/i);
  if (relMatch) {
    const date = new Date();
    const sign = relMatch[1] === '+' ? 1 : -1;
    const amount = parseInt(relMatch[2], 10);
    const unit = relMatch[3].toLowerCase();
    switch (unit) {
      case 'd': date.setDate(date.getDate() + sign * amount); break;
      case 'h': date.setHours(date.getHours() + sign * amount); break;
      case 'm': date.setMinutes(date.getMinutes() + sign * amount); break;
      case 's': date.setSeconds(date.getSeconds() + sign * amount); break;
    }
    return date;
  }

  // Date-only strings (YYYY-MM-DD, YYYY/MM/DD) are parsed as UTC by the
  // Date constructor, which shifts the day in negative-offset timezones.
  // Construct with local timezone components instead.
  const ymdMatch = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (ymdMatch) {
    return new Date(parseInt(ymdMatch[1], 10), parseInt(ymdMatch[2], 10) - 1, parseInt(ymdMatch[3], 10));
  }

  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

export function getFirstDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

export function isDateInRange(date: Date, start: Date | null, end: Date | null): boolean {
  if (!start || !end) return false;
  const t = date.getTime();
  const s = start.getTime();
  const e = end.getTime();
  return t >= Math.min(s, e) && t <= Math.max(s, e);
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function getMonthName(month: number): string {
  return MONTH_NAMES[month];
}
