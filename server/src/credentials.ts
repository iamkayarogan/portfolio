import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerSecret } from './log.js';
import { isSourceId, type SourceId } from './sources/types.js';

/** What is kept per source. The OAuth shapes are stored as the SDK gives them. */
export interface SourceCredentials {
  client?: Record<string, unknown>;
  tokens?: Record<string, unknown>;
  verifier?: string;
  state?: string;
}

/** File-backed store for client registrations and tokens. The file is mode 600. */
export class CredentialStore {
  constructor(private readonly file: string) {
    const all = this.readAll();
    for (const creds of Object.values(all)) remember(creds);
    // A sign-in for a source the tracker no longer uses must not stay on disk.
    const current = Object.fromEntries(Object.entries(all).filter(([id]) => isSourceId(id)));
    if (Object.keys(current).length < Object.keys(all).length) this.writeAll(current);
  }

  get(source: SourceId): SourceCredentials {
    return this.readAll()[source] ?? {};
  }

  /** Merges `patch` into the stored record. A key set to undefined is removed. */
  update(source: SourceId, patch: Partial<SourceCredentials>): void {
    const all = this.readAll();
    const next: SourceCredentials = { ...all[source], ...patch };
    for (const key of Object.keys(next) as (keyof SourceCredentials)[]) {
      if (next[key] === undefined) delete next[key];
    }
    all[source] = next;
    remember(next);
    this.writeAll(all);
  }

  /** Removes everything held for a source, including its client registration. */
  delete(source: SourceId): void {
    const all = this.readAll();
    delete all[source];
    this.writeAll(all);
  }

  hasTokens(source: SourceId): boolean {
    return this.get(source).tokens !== undefined;
  }

  private readAll(): Partial<Record<SourceId, SourceCredentials>> {
    if (!existsSync(this.file)) return {};
    const text = readFileSync(this.file, 'utf8').trim();
    return text ? (JSON.parse(text) as Partial<Record<SourceId, SourceCredentials>>) : {};
  }

  private writeAll(all: Partial<Record<SourceId, SourceCredentials>>): void {
    writeFileSync(this.file, JSON.stringify(all, null, 2), { mode: 0o600 });
    chmodSync(this.file, 0o600);
  }
}

function remember(creds: SourceCredentials): void {
  registerSecret(creds.verifier);
  registerSecret(creds.state);
  for (const bag of [creds.tokens, creds.client]) {
    for (const [key, value] of Object.entries(bag ?? {})) {
      if (typeof value === 'string' && /token|secret/i.test(key)) registerSecret(value);
    }
  }
}
