import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface DataPaths {
  dir: string;
  db: string;
  credentials: string;
}

/** Where the tracker keeps its state. Deliberately outside the repository. */
export function defaultDataDir(): string {
  return (
    process.env.PORTFOLIO_TRACKER_DATA_DIR ??
    join(homedir(), 'Library', 'Application Support', 'portfolio-tracker')
  );
}

/** Creates the data directory and both files with owner-only permissions. */
export function ensureDataPaths(dir: string = defaultDataDir()): DataPaths {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const paths: DataPaths = {
    dir,
    db: join(dir, 'tracker.db'),
    credentials: join(dir, 'credentials.json'),
  };
  for (const file of [paths.db, paths.credentials]) {
    if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600));
    chmodSync(file, 0o600);
  }
  return paths;
}
