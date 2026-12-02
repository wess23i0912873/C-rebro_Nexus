import { describe, expect, it } from 'vitest';
import {
  getDateForMonthOffset,
  getCivilMonthKey,
  getUpcomingDateForDay,
  isCivilDateInRange,
  parseCivilDate,
  toCivilISODate,
} from '../../src/lib/dateUtils.js';

describe('civil date helpers', () => {
  it('parses YYYY-MM-DD as a local civil date rather than UTC', () => {
    const parsed = parseCivilDate('2025-01-01');

    expect(parsed).toBeInstanceOf(Date);
    expect(parsed.getFullYear()).toBe(2025);
    expect(parsed.getMonth()).toBe(0);
    expect(parsed.getDate()).toBe(1);
    expect(toCivilISODate(parsed)).toBe('2025-01-01');
  });

  it('formats a local-midnight date without shifting it through UTC', () => {
    const localMidnight = new Date(2025, 0, 1, 0, 0, 0);

    expect(toCivilISODate(localMidnight)).toBe('2025-01-01');
  });

  it('includes the first and last days of a month in an inclusive range', () => {
    expect(isCivilDateInRange('2025-02-01', '2025-02-01', '2025-02-28')).toBe(true);
    expect(isCivilDateInRange('2025-02-28', '2025-02-01', '2025-02-28')).toBe(true);
    expect(isCivilDateInRange('2025-01-31', '2025-02-01', '2025-02-28')).toBe(false);
    expect(isCivilDateInRange('2025-03-01', '2025-02-01', '2025-02-28')).toBe(false);
  });

  it('keeps the year boundary and month key when given an ISO date string', () => {
    expect(toCivilISODate('2025-12-31T23:30:00.000Z')).toBe('2025-12-31');
    expect(getCivilMonthKey('2025-12-31')).toBe('2025-12');
    expect(getCivilMonthKey('2026-01-01')).toBe('2026-01');
  });

  it('rejects invalid civil dates and invalid range bounds', () => {
    expect(parseCivilDate('2025-02-29')).toBeNull();
    expect(isCivilDateInRange('2025-02-01', '2025-02-28', '2025-02-01')).toBe(false);
    expect(isCivilDateInRange('not-a-date', '2025-01-01', '2025-01-31')).toBe(false);
  });

  it('chooses the next future due date and avoids month-end overflow', () => {
    expect(toCivilISODate(getUpcomingDateForDay(10, new Date(2026, 10, 21))))
      .toBe('2026-12-10');
    expect(toCivilISODate(getUpcomingDateForDay(10, new Date(2026, 10, 9))))
      .toBe('2026-11-10');
    expect(toCivilISODate(getDateForMonthOffset(1, 10, new Date(2026, 0, 31))))
      .toBe('2026-02-10');
  });
});
