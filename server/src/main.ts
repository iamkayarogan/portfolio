import { join } from 'node:path';
import { LOOPBACK_HOST, buildApp } from './app.js';
import { CredentialStore } from './credentials.js';
import { openDb } from './db.js';
import { fetchPublicUsdInr } from './fx.js';
import { createLogger } from './log.js';
import { ensureDataPaths } from './paths.js';
import { Repo } from './repo.js';
import { Scheduler } from './scheduler.js';
import { guardCaller } from './sources/guard.js';
import { KiteAdapter } from './sources/kite.js';
import { ENDPOINTS, McpSession } from './sources/session.js';
import { TickertapeAdapter } from './sources/tickertape.js';
import { Tracker } from './tracker.js';

// Changing the port changes the sign-in redirect address, which each provider
// has on record, so both sources would need connecting again.
const port = Number(process.env.PORT ?? 4700);
const log = createLogger();

const paths = ensureDataPaths();
const repo = new Repo(openDb(paths.db));
const creds = new CredentialStore(paths.credentials);

const redirect = (source: string) => `http://${LOOPBACK_HOST}:${port}/auth/${source}/callback`;
const kiteSession = new McpSession('kite', ENDPOINTS.kite, creds, redirect('kite'), log);
const tickertapeSession = new McpSession('tickertape', ENDPOINTS.tickertape, creds, redirect('tickertape'), log);

// Adapters can only reach a source through the read allowlist.
const kite = new KiteAdapter(guardCaller('kite', kiteSession, log));
const tickertape = new TickertapeAdapter(guardCaller('tickertape', tickertapeSession, log));

const tracker = new Tracker({
  repo,
  creds,
  sessions: { kite: kiteSession, tickertape: tickertapeSession },
  adapters: { kite, tickertape },
  liveUsdInr: () => tickertape.fetchUsdInr(),
  publicUsdInr: () => fetchPublicUsdInr(),
  log,
});

const app = buildApp({ tracker, repo, log, port, webDir: join(import.meta.dirname, '..', 'web') });
const scheduler = new Scheduler(tracker, log);

await app.listen({ host: LOOPBACK_HOST, port });
log.info(`dashboard: http://${LOOPBACK_HOST}:${port}  (this machine only)`);
log.info(`data: ${paths.dir}`);

scheduler.start();
void tracker
  .syncAll()
  .then(() => tracker.revalue())
  .catch((err: unknown) => log.error('start-up sync failed', err));

const shutdown = async () => {
  scheduler.stop();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
