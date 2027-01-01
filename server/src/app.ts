import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { DepositValidationError, validateDeposit } from './fd.js';
import { PERIODS, history, type Period } from './history.js';
import type { Logger } from './log.js';
import type { Repo } from './repo.js';
import { isSourceId, type AssetClass } from './sources/types.js';
import { istDate } from './time.js';
import type { Tracker } from './tracker.js';

export const LOOPBACK_HOST = '127.0.0.1';

export interface AppOptions {
  tracker: Tracker;
  repo: Repo;
  log: Logger;
  port: number;
  /** Built dashboard to serve, if present. */
  webDir?: string;
  now?: () => Date;
}

export function buildApp(opts: AppOptions): FastifyInstance {
  const { tracker, repo, log } = opts;
  const now = opts.now ?? (() => new Date());
  const app = Fastify();
  const allowedHosts = new Set([`${LOOPBACK_HOST}:${opts.port}`, `localhost:${opts.port}`]);

  // Loopback binding keeps other devices out; this also stops a web page on
  // another site from reaching the app through a rebound DNS name.
  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host ?? '';
    const viaDevProxy = /^(127\.0\.0\.1|localhost):5173$/.test(host);
    if (!allowedHosts.has(host) && !viaDevProxy) return reply.code(403).send({ error: 'forbidden host' });
  });

  app.get('/api/state', async () => tracker.state());

  app.get('/api/events', (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const send = (state: unknown) => reply.raw.write(`data: ${JSON.stringify(state)}\n\n`);
    send(tracker.state());
    const unsubscribe = tracker.subscribe(send);
    req.raw.on('close', unsubscribe);
    // A dashboard just opened: bring prices up to date without waiting for the timer.
    void tracker
      .refreshPrices()
      .then(() => tracker.revalue())
      .catch((err: unknown) => log.error('refresh on connect failed', err));
  });

  app.post('/api/refresh', async () => {
    await tracker.syncAll();
    await tracker.refreshPrices({ force: true });
    return tracker.revalue();
  });

  // ---- sources ----

  app.get<{ Params: { source: string } }>('/auth/:source/start', async (req, reply) => {
    const { source } = req.params;
    if (!isSourceId(source)) return reply.code(404).send({ error: 'unknown source' });
    try {
      const url = await tracker.startSignIn(source);
      return reply.redirect(url ?? '/');
    } catch (err) {
      log.error(`${source}: could not start sign-in`, err);
      return reply.redirect(`/?signin_error=${source}`);
    }
  });

  app.get<{ Params: { source: string }; Querystring: { code?: string; state?: string; error?: string } }>(
    '/auth/:source/callback',
    async (req, reply) => {
      const { source } = req.params;
      if (!isSourceId(source)) return reply.code(404).send({ error: 'unknown source' });
      try {
        await tracker.finishSignIn(source, req.query);
        return reply.redirect('/');
      } catch (err) {
        log.error(`${source}: sign-in did not complete`, err);
        return reply.redirect(`/?signin_error=${source}`);
      }
    },
  );

  app.post<{ Params: { source: string } }>('/api/sources/:source/disconnect', async (req, reply) => {
    const { source } = req.params;
    if (!isSourceId(source)) return reply.code(404).send({ error: 'unknown source' });
    await tracker.disconnect(source);
    return tracker.state();
  });

  // ---- fixed deposits ----

  const depositError = (err: unknown) =>
    err instanceof DepositValidationError ? { field: err.field, message: err.message } : null;

  app.post('/api/deposits', async (req, reply) => {
    try {
      repo.addDeposit(validateDeposit(req.body));
    } catch (err) {
      const problem = depositError(err);
      if (!problem) throw err;
      return reply.code(400).send(problem);
    }
    return tracker.revalue();
  });

  app.put<{ Params: { id: string } }>('/api/deposits/:id', async (req, reply) => {
    try {
      const updated = repo.updateDeposit(Number(req.params.id), validateDeposit(req.body));
      if (!updated) return reply.code(404).send({ error: 'no such deposit' });
    } catch (err) {
      const problem = depositError(err);
      if (!problem) throw err;
      return reply.code(400).send(problem);
    }
    return tracker.revalue();
  });

  app.delete<{ Params: { id: string } }>('/api/deposits/:id', async (req, reply) => {
    if (!repo.deleteDeposit(Number(req.params.id))) return reply.code(404).send({ error: 'no such deposit' });
    return tracker.revalue();
  });

  // ---- holdings ----

  app.put<{ Body: { instrumentKey?: string; class?: string } }>('/api/holdings/class', async (req, reply) => {
    const { instrumentKey, class: assetClass } = req.body ?? {};
    const holding = repo.holdings().find((h) => h.instrumentKey === instrumentKey);
    if (!holding) return reply.code(404).send({ error: 'no such holding' });
    if (holding.assetType === 'in_stock') return reply.code(400).send({ error: 'stocks are always equity' });
    if (!['equity', 'debt', 'other'].includes(assetClass ?? '')) {
      return reply.code(400).send({ error: 'class must be equity, debt or other' });
    }
    repo.setClassOverride(holding.instrumentKey, assetClass as AssetClass);
    return tracker.revalue();
  });

  // ---- history ----

  app.get<{ Querystring: { period?: string } }>('/api/history', async (req, reply) => {
    const period = (req.query.period ?? 'all') as Period;
    if (!PERIODS.includes(period)) return reply.code(400).send({ error: 'unknown period' });
    return { period, snapshots: history(repo, period, istDate(now())) };
  });

  if (opts.webDir && existsSync(opts.webDir)) {
    void app.register(fastifyStatic, { root: opts.webDir });
  }

  return app;
}
