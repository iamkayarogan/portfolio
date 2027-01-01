import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, test } from 'vitest';
import { CredentialStore } from '../src/credentials.js';
import { migrate, openDb } from '../src/db.js';
import { createLogger } from '../src/log.js';
import { defaultDataDir, ensureDataPaths } from '../src/paths.js';
import { Repo } from '../src/repo.js';
import { tempDir, usd } from './helpers.js';

const mode = (file: string) => statSync(file).mode & 0o777;

describe('data directory', () => {
  test('default location is outside the repository', () => {
    const saved = process.env.PORTFOLIO_TRACKER_DATA_DIR;
    delete process.env.PORTFOLIO_TRACKER_DATA_DIR;
    try {
      const repoRoot = resolve(import.meta.dirname, '..', '..');
      const dir = resolve(defaultDataDir());
      expect(dir.startsWith(repoRoot + sep)).toBe(false);
      expect(dir).toContain('Application Support');
    } finally {
      if (saved !== undefined) process.env.PORTFOLIO_TRACKER_DATA_DIR = saved;
    }
  });

  test('database and credentials files are owner-only', () => {
    const paths = ensureDataPaths(tempDir());
    expect(mode(paths.db)).toBe(0o600);
    expect(mode(paths.credentials)).toBe(0o600);
    expect(mode(paths.dir)).toBe(0o700);
  });
});

describe('migrations', () => {
  test('create every table on an empty database and are safe to re-run', () => {
    const db = new Database(':memory:');
    migrate(db);
    migrate(db);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    for (const t of ['holdings', 'holding_overrides', 'fixed_deposits', 'quotes', 'source_status', 'snapshots']) {
      expect(tables).toContain(t);
    }
  });

  test('a database from before NAV dates loses only its guessed previous NAVs', () => {
    const db = new Database(':memory:');
    migrate(db);
    db.exec('ALTER TABLE quotes DROP COLUMN nav_date; ALTER TABLE quotes DROP COLUMN previous_nav_date');
    db.exec('ALTER TABLE holdings DROP COLUMN invested_inr');
    db.pragma('user_version = 1');
    const add = db.prepare("INSERT INTO quotes VALUES (?, 'kite', 110, 100, 'INR', '2026-12-30T00:00:00Z', 0)");
    add.run('MF:INF1');
    add.run('NSE:INFY');
    migrate(db);
    expect(db.prepare('SELECT instrument_key AS k, price, previous_close AS prev, nav_date AS date FROM quotes ORDER BY k').all()).toEqual([
      { k: 'MF:INF1', price: 110, prev: null, date: null },
      { k: 'NSE:INFY', price: 110, prev: 100, date: null },
    ]);
  });

  test('reopening an existing database keeps its data', () => {
    const { db: file } = ensureDataPaths(tempDir());
    const first = openDb(file);
    first.prepare("INSERT INTO source_status (source, state) VALUES ('kite', 'connected')").run();
    first.close();
    const second = openDb(file);
    expect(second.prepare('SELECT COUNT(*) AS n FROM source_status').get()).toEqual({ n: 1 });
  });

  test('the rupees paid for a holding are kept, and stay unknown when not given', () => {
    const repo = new Repo(openDb(ensureDataPaths(tempDir()).db));
    repo.replaceHoldings('indmoney', [{ ...usd('US:A', 1, 10), investedInr: 950 }, usd('US:B', 1, 10)]);
    expect(repo.holdings().map((h) => h.investedInr)).toEqual([950, null]);
  });

  test('moving to INDmoney drops what Tickertape left and nothing else', () => {
    const { db: file } = ensureDataPaths(tempDir());
    const old = openDb(file);
    old.exec('ALTER TABLE holdings DROP COLUMN invested_inr');
    old.pragma('user_version = 2');
    for (const source of ['kite', 'tickertape']) {
      old.prepare("INSERT INTO holdings VALUES (?, ?, 'x', 'us_etf', 1, 1, 'USD', NULL)").run(source, `K:${source}`);
      old.prepare("INSERT INTO quotes (instrument_key, source, price, currency, fetched_at) VALUES (?, ?, 1, 'USD', 'now')").run(`K:${source}`, source);
      old.prepare("INSERT INTO source_status (source, state) VALUES (?, 'connected')").run(source);
    }
    old.prepare("INSERT INTO snapshots VALUES ('2026-12-30', 1, 1, '{}')").run();
    old.close();
    const db = openDb(file);
    for (const table of ['holdings', 'quotes', 'source_status']) {
      expect(db.prepare(`SELECT source FROM ${table}`).all()).toEqual([{ source: 'kite' }]);
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM snapshots').get()).toEqual({ n: 1 });
  });
});

describe('credential store', () => {
  const tokens = { access_token: 'tok_SUPERSECRET_12345', refresh_token: 'ref_SUPERSECRET_67890', scope: 'default' };

  test('round-trips and survives a new instance', () => {
    const { credentials } = ensureDataPaths(tempDir());
    new CredentialStore(credentials).update('kite', { client: { client_id: 'abc' }, tokens });
    const again = new CredentialStore(credentials);
    expect(again.get('kite').tokens).toEqual(tokens);
    expect(again.hasTokens('kite')).toBe(true);
    expect(again.hasTokens('indmoney')).toBe(false);
    expect(mode(credentials)).toBe(0o600);
  });

  test('a sign-in for a source no longer used is removed at start-up', () => {
    const { credentials } = ensureDataPaths(tempDir());
    writeFileSync(credentials, JSON.stringify({ kite: { tokens }, tickertape: { tokens } }));
    expect(new CredentialStore(credentials).hasTokens('kite')).toBe(true);
    expect(Object.keys(JSON.parse(readFileSync(credentials, 'utf8')))).toEqual(['kite']);
  });

  test('a key set to undefined is removed, and delete removes the source', () => {
    const store = new CredentialStore(ensureDataPaths(tempDir()).credentials);
    store.update('kite', { client: { client_id: 'abc' }, tokens });
    store.update('kite', { tokens: undefined });
    expect(store.get('kite')).toEqual({ client: { client_id: 'abc' } });
    store.delete('kite');
    expect(store.get('kite')).toEqual({});
  });

  test('token values never reach log output', () => {
    const store = new CredentialStore(ensureDataPaths(tempDir()).credentials);
    store.update('kite', { tokens });
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line));
    log.info(`calling with ${tokens.access_token}`);
    log.error('refresh failed', new Error(`bad token ${tokens.refresh_token}`));
    log.warn('header was Authorization: Bearer abc.def-ghi_jkl');
    const out = lines.join('\n');
    expect(out).not.toContain(tokens.access_token);
    expect(out).not.toContain(tokens.refresh_token);
    expect(out).not.toContain('abc.def-ghi_jkl');
    expect(out).toContain('<redacted>');
  });
});
