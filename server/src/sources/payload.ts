import {
  MalformedResponseError,
  NeedsSignInError,
  RateLimitedError,
  type ToolResult,
} from './types.js';

/** The text of a tool result's first text block, or '' if there is none. */
export function resultText(result: ToolResult): string {
  const blocks = Array.isArray(result.content) ? result.content : [];
  for (const block of blocks) {
    const b = block as { type?: unknown; text?: unknown };
    if (b?.type === 'text' && typeof b.text === 'string') return b.text;
  }
  return '';
}

/** Turns a tool-level error result into the right exception. */
export function throwIfError(result: ToolResult, what: string): void {
  if (!result.isError) return;
  const text = resultText(result);
  if (/session|log ?in|sign ?in|unauthori[sz]ed|token (is )?(invalid|expired)|not authenticated/i.test(text)) {
    throw new NeedsSignInError(text.slice(0, 200));
  }
  if (/too many requests|rate.?limit/i.test(text)) throw new RateLimitedError(text.slice(0, 200));
  throw new Error(`${what} failed: ${text.slice(0, 200) || 'unknown error'}`);
}

/** The structured payload of a result: `structuredContent`, else JSON parsed from its text. */
export function jsonPayload(result: ToolResult, what: string): unknown {
  throwIfError(result, what);
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = resultText(result);
  try {
    return JSON.parse(text);
  } catch {
    throw new MalformedResponseError(`${what}: response is not JSON`);
  }
}

/** Parses simple comma-separated text with a header row into records. */
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  const header = lines.shift()?.split(',').map((h) => h.trim()) ?? [];
  return lines.map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()]));
  });
}

const DEBT_WORDS = /\b(LIQUID|DEBT|GILT|BOND|OVERNIGHT|MONEY MARKET|SHORT DURATION|LOW DURATION|CORPORATE|BANKING (AND|&) PSU|CREDIT RISK|G-?SEC|TREASURY)\b|LIQUIDBEES|LIQUIDCASE/i;
const OTHER_WORDS = /\b(GOLD|SILVER|COMMODIT\w*)\b|GOLDBEES|SILVERBEES|GOLDCASE/i;

/** Best-effort class from an instrument's name. Null means "no opinion". */
export function classHintFromName(name: string): 'debt' | 'other' | null {
  if (OTHER_WORDS.test(name)) return 'other';
  if (DEBT_WORDS.test(name)) return 'debt';
  return null;
}
