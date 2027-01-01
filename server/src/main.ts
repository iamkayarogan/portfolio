import { join } from 'node:path';
import { fetchFundNavs } from './amfi.js';
import { LOOPBACK_HOST, buildApp } from './app.js';
import { CredentialStore } from './credentials.js';
import { openDb } from './db.js';
import { fetchPublicUsdInr } from './fx.js';
import { createLogger } from './log.js';
import { ensureDataPaths } from './paths.js';
import { Repo } from './repo.js';
import { Scheduler } from './scheduler.js';
import { GrowwAdapter } from './sources/groww.js';
import { guardCaller } from './sources/guard.js';
import { IndmoneyAdapter } from './sources/indmoney.js';
import { KiteAdapter } from './sources/kite.js';
import { ENDPOINTS, McpSession } from './sources/session.js';
import { Tracker } from './tracker.js';

// Changing the port changes the sign-in redirect address, which each provider
// has on record, so Zerodha and INDmoney would need connecting again.
const port = Number(process.env.PORT ?? 4700);
const log = createLogger();

const paths = ensureDataPaths();
const repo = new Repo(openDb(paths.db));
const creds = new CredentialStore(paths.credentials);

const redirect = (source: string) => `http://${LOOPBACK_HOST}:${port}/auth/${source}/callback`;
const kiteSession = new McpSession('kite', ENDPOINTS.kite, creds, redirect('kite'), log);
const indmoneySession = new McpSession('indmoney', ENDPOINTS.indmoney, creds, redirect('indmoney'), log);
const growwSession = new McpSession('groww', ENDPOINTS.groww, creds, redirect('groww'), log);

// Adapters can only reach a source through the read allowlist.
const kite = new KiteAdapter(guardCaller('kite', kiteSession, log));
const indmoney = new IndmoneyAdapter(guardCaller('indmoney', indmoneySession, log));
const groww = new GrowwAdapter(guardCaller('groww', growwSession, log));

const tracker = new Tracker({
  repo,
  creds,
  sessions: { kite: kiteSession, indmoney: indmoneySession, groww: growwSession },
  adapters: { kite, indmoney, groww },
  publicUsdInr: () => fetchPublicUsdInr(),
  fundNavs: (isins, known) => fetchFundNavs(isins, known),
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
