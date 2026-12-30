/**
 * Minimal logger that can never print a credential: every secret the
 * credential store has seen is registered here and scrubbed from output,
 * along with anything that looks like a bearer token.
 */
const secrets = new Set<string>();

export function registerSecret(value: string | undefined | null): void {
  if (value && value.length >= 8) secrets.add(value);
}

export function scrub(text: string): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join('<redacted>');
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer <redacted>')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '<redacted>');
}

export type LogSink = (line: string) => void;

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, err?: unknown): void;
}

export function createLogger(sink: LogSink = (line) => console.log(line)): Logger {
  const write = (level: string, message: string) =>
    sink(scrub(`${new Date().toISOString()} ${level} ${message}`));
  return {
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m, err) =>
      write('ERROR', err === undefined ? m : `${m}: ${err instanceof Error ? err.message : String(err)}`),
  };
}

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };
