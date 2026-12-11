import type { ChartWidget } from './types';

export interface DateRange { from: string; to: string }
export interface Period { start: string; end: string }

const iso = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const dateHeader = /\b(date|period|year|quarter|month|week|deadline|due)\b/i;

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dayString(year: number, month: number, day: number) {
  return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

export function parsePeriod(raw: string): Period | undefined {
  const value = raw.trim().replace(/^(\d{4}-\d{2}-\d{2})[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/, '$1');
  const match = iso.exec(value);
  const quarter = /^(\d{4})\s*[- ]?\s*Q([1-4])$/i.exec(value);
  const named = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(value);
  if (quarter) {
    const year = Number(quarter[1]);
    const endMonth = Number(quarter[2]) * 3;
    if (year < 1000) return;
    return { start: dayString(year, endMonth - 2, 1), end: dayString(year, endMonth, daysInMonth(year, endMonth)) };
  }
  if (!match && !named) return;
  const year = Number(match?.[1] ?? named?.[3]);
  const month = named ? monthNames.indexOf(named[2].toLowerCase().slice(0, 3)) + 1 : Number(match?.[2] ?? 1);
  const day = Number(match?.[3] ?? named?.[1] ?? 1);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return;
  const endMonth = match && !match[2] ? 12 : month;
  const endDay = match && !match[3] ? daysInMonth(year, endMonth) : day;
  return { start: dayString(year, month, day), end: dayString(year, endMonth, endDay) };
}

export function temporalColumn(columns: string[], rows: string[][]) {
  return columns.findIndex((column, index) => dateHeader.test(column) && rows.some(row => parsePeriod(row[index] || '')));
}

export function matchesRange(period: Period | undefined, range: DateRange) {
  if (!range.from && !range.to) return true;
  return !!period && (!range.from || period.end >= range.from) && (!range.to || period.start <= range.to);
}

export function isTemporalSeries(chart: ChartWidget) {
  return chart.kind === 'line' && chart.points.length > 0 && chart.points.every(point => !!parsePeriod(point.label));
}

export function compareCell(a: string, b: string) {
  const number = (value: string) => {
    const normalized = value.trim().replace(/^[€£₹$]\s*|\s*%$/g, '').replaceAll(',', '');
    return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : undefined;
  };
  const first = number(a);
  const second = number(b);
  if (first !== undefined && second !== undefined) return first - second;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
