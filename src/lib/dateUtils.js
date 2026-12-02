function isValidCivilDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function parseCivilDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12);
  }
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (isoMatch) {
    const [, yearText, monthText, dayText] = isoMatch;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    if (!isValidCivilDate(year, month, day)) return null;
    return new Date(year, month - 1, day, 12);
  }

  const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    const year = Number(brMatch[3]);
    if (!isValidCivilDate(year, month, day)) return null;
    return new Date(year, month - 1, day, 12);
  }

  return null;
}

export function toCivilISODate(value) {
  const date = parseCivilDate(value);
  if (!date) return '';
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function isCivilDateInRange(value, start, end) {
  const date = toCivilISODate(value);
  const startDate = toCivilISODate(start);
  const endDate = toCivilISODate(end);
  return Boolean(date && startDate && endDate && startDate <= endDate && date >= startDate && date <= endDate);
}

export function getCivilMonthKey(value) {
  const isoDate = toCivilISODate(value);
  return isoDate ? isoDate.slice(0, 7) : '';
}

export function getDateForMonthOffset(monthOffset, day, referenceDate = new Date()) {
  if (
    !Number.isInteger(monthOffset) ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !(referenceDate instanceof Date) ||
    Number.isNaN(referenceDate.getTime())
  ) return null;

  const monthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + monthOffset, 1, 12);
  const lastDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0, 12).getDate();
  return new Date(monthStart.getFullYear(), monthStart.getMonth(), Math.min(day, lastDay), 12);
}

export function getUpcomingDateForDay(day, referenceDate = new Date()) {
  const dateThisMonth = getDateForMonthOffset(0, day, referenceDate);
  if (!dateThisMonth) return null;

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    12
  );
  return dateThisMonth < today
    ? getDateForMonthOffset(1, day, referenceDate)
    : dateThisMonth;
}
