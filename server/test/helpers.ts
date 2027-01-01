import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FundNav } from '../src/amfi.js';
import { CredentialStore } from '../src/credentials.js';
import { openDb } from '../src/db.js';
import { silentLogger, type Logger } from '../src/log.js';
import { ensureDataPaths } from '../src/paths.js';
import { Repo } from '../src/repo.js';
import type {
  Holding,
  Quote,
  SourceAdapter,
  SourceId,
  ToolCaller,
  ToolResult,
} from '../src/sources/types.js';
import { Tracker, type SessionControl, type TrackerDeps } from '../src/tracker.js';

export function fixture(name: string): ToolResult {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8')) as ToolResult;
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'portfolio-tracker-test-'));
}

/** A caller that answers from a table keyed by `tool` or `tool:mode`, and records every call. */
export function fakeCaller(responses: Record<string, ToolResult | (() => ToolResult)>) {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const caller: ToolCaller = {
    async call(tool, args) {
      calls.push({ tool, args });
      const hit = responses[`${tool}:${String(args.mode)}`] ?? responses[tool];
      if (!hit) throw new Error(`no fake response for ${tool}`);
      return typeof hit === 'function' ? hit() : hit;
    },
  };
  return { caller, calls };
}

export class FakeAdapter implements SourceAdapter {
  holdings: Holding[] = [];
  quotes: Quote[] = [];
  holdingsError: Error | null = null;
  quotesError: Error | null = null;
  holdingsCalls = 0;
  quotesCalls = 0;

  constructor(readonly id: SourceId) {}

  async fetchHoldings(): Promise<Holding[]> {
    this.holdingsCalls++;
    if (this.holdingsError) throw this.holdingsError;
    return this.holdings;
  }

  async fetchQuotes(): Promise<Quote[]> {
    this.quotesCalls++;
    if (this.quotesError) throw this.quotesError;
    return this.quotes;
  }
}

export class FakeSession implements SessionControl {
  startUrl: string | null = 'https://provider.example/authorize';
  finishError: Error | null = null;
  closed = false;

  async startSignIn(): Promise<string | null> {
    return this.startUrl;
  }

  async finishSignIn(params: { code?: string; error?: string }): Promise<void> {
    if (params.error) throw new Error(`refused: ${params.error}`);
    if (this.finishError) throw this.finishError;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

export const inr = (key: string, quantity: number, averagePrice: number, extra: Partial<Holding> = {}): Holding => ({
  source: 'kite',
  instrumentKey: key,
  name: key,
  assetType: 'in_stock',
  quantity,
  averagePrice,
  currency: 'INR',
  classHint: null,
  ...extra,
});

export const usd = (key: string, quantity: number, averagePrice: number): Holding => ({
  source: 'indmoney',
  instrumentKey: key,
  name: key,
  assetType: 'us_etf',
  quantity,
  averagePrice,
  currency: 'USD',
  classHint: null,
});

export interface Harness {
  dir: string;
  repo: Repo;
  creds: CredentialStore;
  kite: FakeAdapter;
  indmoney: FakeAdapter;
  groww: FakeAdapter;
  sessions: Record<SourceId, FakeSession>;
  tracker: Tracker;
  fx: { public: number | null; publicCalls: number };
  /** What AMFI answers, by ISIN. Empty: it lists none of the funds. */
  amfi: { navs: Record<string, FundNav>; historyError: string | null; error: Error | null; calls: number };
}

export function harness(overrides: Partial<TrackerDeps> & { log?: Logger; dir?: string } = {}): Harness {
  const dir = overrides.dir ?? tempDir();
  const paths = ensureDataPaths(dir);
  const repo = new Repo(openDb(paths.db));
  const creds = new CredentialStore(paths.credentials);
  const kite = new FakeAdapter('kite');
  const indmoney = new FakeAdapter('indmoney');
  const groww = new FakeAdapter('groww');
  const sessions = { kite: new FakeSession(), indmoney: new FakeSession(), groww: new FakeSession() };
  const fx = { public: null as number | null, publicCalls: 0 };
  const amfi: Harness['amfi'] = { navs: {}, historyError: null, error: null, calls: 0 };
  const tracker = new Tracker({
    repo,
    creds,
    sessions,
    adapters: { kite, indmoney, groww },
    publicUsdInr: async () => {
      fx.publicCalls++;
      return fx.public;
    },
    fundNavs: async (isins) => {
      amfi.calls++;
      if (amfi.error) throw amfi.error;
      return {
        navs: new Map(Object.entries(amfi.navs).filter(([isin]) => isins.includes(isin))),
        historyError: amfi.historyError,
      };
    },
    log: silentLogger,
    ...overrides,
  });
  return { dir, repo, creds, kite, indmoney, groww, sessions, tracker, fx, amfi };
}

/** Puts a source into the connected state without going through sign-in. */
export function connect(h: Harness, source: SourceId): void {
  h.repo.setStatus(source, { state: 'connected' });
}
