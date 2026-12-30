import Database from 'better-sqlite3';

export type Db = Database.Database;

/** Each entry runs once, in order. Never edit an entry that has shipped; add a new one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE holdings (
    source          TEXT NOT NULL,
    instrument_key  TEXT NOT NULL,
    name            TEXT NOT NULL,
    asset_type      TEXT NOT NULL,
    quantity        REAL NOT NULL,
    average_price   REAL NOT NULL,
    currency        TEXT NOT NULL,
    class_hint      TEXT,
    PRIMARY KEY (source, instrument_key)
  );
  CREATE TABLE holding_overrides (
    instrument_key  TEXT PRIMARY KEY,
    class           TEXT NOT NULL
  );
  CREATE TABLE fixed_deposits (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    bank            TEXT NOT NULL,
    label           TEXT,
    principal       REAL NOT NULL,
    rate_pct        REAL NOT NULL,
    start_date      TEXT NOT NULL,
    maturity_date   TEXT NOT NULL,
    interest_type   TEXT NOT NULL
  );
  CREATE TABLE quotes (
    instrument_key  TEXT PRIMARY KEY,
    source          TEXT NOT NULL,
    price           REAL NOT NULL,
    previous_close  REAL,
    currency        TEXT NOT NULL,
    fetched_at      TEXT NOT NULL,
    stale           INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE source_status (
    source          TEXT PRIMARY KEY,
    state           TEXT NOT NULL,
    last_success_at TEXT,
    last_error      TEXT
  );
  CREATE TABLE snapshots (
    date            TEXT PRIMARY KEY,
    net_worth       REAL NOT NULL,
    invested        REAL NOT NULL,
    by_asset_type   TEXT NOT NULL
  );
  `,
];

export function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version++) {
    const sql = MIGRATIONS[version]!;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
}

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  migrate(db);
  return db;
}
