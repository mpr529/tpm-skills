import { CARD_LINE_CHARS, MONTHS, WEEKDAYS } from './review_schema.ts';

const MONTH_ABBREVIATION_LENGTH = 3;

export function isText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

export function isList(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function parseDate(iso: unknown): Date | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y = 0, m = 0, d = 0] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function formatDate(iso: string, form: 'long' | 'short' | 'day' | 'title'): string {
  const date = parseDate(iso);
  if (!date) throw new Error(`not a YYYY-MM-DD date: ${iso}`);
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const month = MONTHS[m] ?? '';
  const mon = month.slice(0, MONTH_ABBREVIATION_LENGTH);
  switch (form) {
    case 'long':
      return `${WEEKDAYS[date.getUTCDay()]}, ${month} ${d}, ${y}`;
    case 'short':
      return `${mon} ${d}, ${y}`;
    case 'day':
      return `${mon} ${d}`;
    case 'title':
      return `${m + 1}-${d}-${String(y).slice(2)}`;
    default: {
      const _exhaustive: never = form;
      void _exhaustive;
      return iso;
    }
  }
}

export function gateStyle(gate: string): { color: string; bold: boolean } {
  const g = gate.trim().toLowerCase();
  if (g === 'ga') return { color: 'ACCENT1', bold: true };
  if (['c0', 'customer zero', 'eap', 'beta'].includes(g)) return { color: 'ACCENT4', bold: true };
  return { color: 'LIGHT2', bold: false };
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export function normalizeInlineText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function or(value: unknown, fallback: string): string {
  return isText(value) ? value.trim() : fallback;
}

// Wrapped-line count for a key topic card. Slides wraps at spaces, so words fill each line up to
// CARD_LINE_CHARS; a word longer than a line breaks across lines. Each paragraph takes one line.
function wrappedLines(line: string, width: number): number {
  let lines = 1;
  let used = 0;
  for (const word of line.trim().split(/\s+/).filter(Boolean)) {
    if (used && used + 1 + word.length > width) {
      lines += 1;
      used = 0;
    }
    if (word.length > width) {
      lines += Math.ceil(word.length / width) - (used ? 0 : 1);
      used = word.length % width || width;
      continue;
    }
    used += (used ? 1 : 0) + word.length;
  }
  return lines;
}

export function cardLines(text: string): number {
  return text
    .trim()
    .split('\n')
    .reduce((n, line) => n + wrappedLines(line, CARD_LINE_CHARS), 0);
}
