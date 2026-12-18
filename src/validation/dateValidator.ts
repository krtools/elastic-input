import { isRealDate, isValidDateString } from '../utils/dateUtils';

export type ParseDateFn = (value: string) => Date | null | undefined;

export function validateDate(value: string, parseDateFn?: ParseDateFn): string | null {
  if (value === '') return null;

  // Range syntax: [date TO date], {date TO date}, [date TO date}, {date TO date]
  const rangeMatch = value.match(/^[\[{](.+)\s+TO\s+(.+)[\]}]$/i);
  if (rangeMatch) {
    const startErr = validateSingleDate(rangeMatch[1].trim(), parseDateFn);
    if (startErr) return `Range start: ${startErr}`;
    const endErr = validateSingleDate(rangeMatch[2].trim(), parseDateFn);
    if (endErr) return `Range end: ${endErr}`;
    return null;
  }

  return validateSingleDate(value, parseDateFn);
}

function validateSingleDate(value: string, parseDateFn?: ParseDateFn): string | null {
  // Date math is built in, with or without a custom parser
  if (/^now(\/[dhms])?$/i.test(value)) return null;
  if (/^now[+-]\d+[dhms](\/[dhms])?$/i.test(value)) return null;
  // A custom parser decides alone: anything but a real date is a rejection,
  // and the built-in formats are not tried
  if (parseDateFn) return isRealDate(parseDateFn(value)) ? null : `"${value}" is not a valid date.`;
  if (isValidDateString(value)) return null;
  return `"${value}" is not a valid date. Use YYYY-MM-DD, relative (now-7d), or ISO 8601.`;
}
