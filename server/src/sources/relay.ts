import { createServer, type Server } from 'node:http';

/** Long enough to sign in; after that the port is given back. */
const OPEN_MS = 10 * 60_000;

/**
 * Some providers return the browser only to an address of their own choosing.
 * While a sign-in is under way this listens there, on this machine only, and
 * passes the browser on to the app's usual return address.
 */
export class CallbackRelay {
  private server: Server | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly from: URL,
    private readonly to: URL,
  ) {}

  async open(): Promise<void> {
    this.close();
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', this.from);
      if (req.method !== 'GET' || url.pathname !== this.from.pathname) {
        res.writeHead(404, { Connection: 'close' }).end();
        return;
      }
      const target = new URL(this.to);
      target.search = url.search;
      res.writeHead(302, { Location: target.href, 'Cache-Control': 'no-store', Connection: 'close' }).end();
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(Number(this.from.port), '127.0.0.1', resolve);
    });
    this.server = server;
    this.timer = setTimeout(() => this.close(), OPEN_MS);
    this.timer.unref();
  }

  close(): void {
    clearTimeout(this.timer);
    this.server?.close();
    this.server = undefined;
  }
}
