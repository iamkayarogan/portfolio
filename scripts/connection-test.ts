/**
 * Connection test for the MCP servers.
 *
 *   npm run connection-test -- kite                      sign in, list tools
 *   npm run connection-test -- indmoney                  sign in, list tools
 *   npm run connection-test -- groww                     sign in, list tools
 *   npm run connection-test -- kite call <tool> '<json>' call one tool, print a redacted result
 *   npm run connection-test -- kite call <tool> '<json>' --save <fixture-name>
 *
 * No AI model is involved: this is a plain MCP client. Credentials are kept
 * outside the repository, in ~/Library/Application Support/portfolio-tracker/.
 * Tool results are always redacted before they are printed or saved.
 */
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';

const PORT = 4701;

interface SourceConfig {
  url: string;
  /** Scopes to request. Undefined means "whatever the server's default is". */
  scope?: string;
  /** Scopes that must never be requested or granted. */
  forbiddenScopes: string[];
  /** How the app identifies itself when exchanging tokens. Default: public client, no secret. */
  clientAuth?: 'none' | 'client_secret_post' | 'client_secret_basic';
  /** Default: authorization code with refresh. */
  grantTypes?: string[];
  /** The return address, for a provider that accepts only its own. Default: this script's port. */
  redirectUrl?: string;
}

const SOURCES: Record<string, SourceConfig> = {
  kite: { url: 'https://mcp.kite.trade/mcp', forbiddenScopes: [] },
  indmoney: {
    url: 'https://mcp.indmoney.com/mcp',
    scope: 'portfolio:read market:read',
    forbiddenScopes: ['insights:write'],
    // Its token endpoint does not accept public clients.
    clientAuth: 'client_secret_post',
  },
  groww: {
    // The address without the trailing slash only redirects here.
    url: 'https://mcp.groww.in/mcp/',
    forbiddenScopes: [],
    // Both as its authorization server advertises: no public clients, no refresh tokens.
    clientAuth: 'client_secret_basic',
    grantTypes: ['authorization_code'],
    // The only return address Groww accepts for apps on a computer.
    redirectUrl: 'http://localhost:52155/oauth/callback',
  },
};

const DATA_DIR = join(homedir(), 'Library', 'Application Support', 'portfolio-tracker');
const CRED_FILE = join(DATA_DIR, 'connection-test-credentials.json');

function redirectUrlFor(source: string, cfg: SourceConfig): string {
  return cfg.redirectUrl ?? `http://127.0.0.1:${PORT}/auth/${source}/callback`;
}

interface StoredCreds {
  client?: OAuthClientInformationMixed;
  /** The return address `client` was registered with. */
  redirectUrl?: string;
  tokens?: OAuthTokens;
  tokensSavedAt?: string;
  verifier?: string;
}

function loadAll(): Record<string, StoredCreds> {
  if (!existsSync(CRED_FILE)) return {};
  const all = JSON.parse(readFileSync(CRED_FILE, 'utf8')) as Record<string, StoredCreds>;
  // Sign-ins for sources no longer used are dropped at the next save.
  return Object.fromEntries(Object.entries(all).filter(([source]) => source in SOURCES));
}

function saveAll(all: Record<string, StoredCreds>): void {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CRED_FILE, JSON.stringify(all, null, 2), { mode: 0o600 });
  chmodSync(CRED_FILE, 0o600);
}

function update(source: string, patch: Partial<StoredCreds>): void {
  const all = loadAll();
  all[source] = { ...all[source], ...patch };
  saveAll(all);
}

function makeProvider(source: string, cfg: SourceConfig): OAuthClientProvider {
  const redirectUrl = redirectUrlFor(source, cfg);
  const clientMetadata: OAuthClientMetadata = {
    client_name: 'portfolio-tracker',
    redirect_uris: [redirectUrl],
    grant_types: cfg.grantTypes ?? ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: cfg.clientAuth ?? 'none',
    ...(cfg.scope ? { scope: cfg.scope } : {}),
  };
  return {
    get redirectUrl() {
      return redirectUrl;
    },
    get clientMetadata() {
      return clientMetadata;
    },
    clientInformation: () => {
      const saved = loadAll()[source];
      // A registration only works with the return address it was made for.
      return !saved?.redirectUrl || saved.redirectUrl === redirectUrl ? saved?.client : undefined;
    },
    saveClientInformation: (client) => update(source, { client, redirectUrl }),
    tokens: () => loadAll()[source]?.tokens,
    saveTokens: (tokens) => update(source, { tokens, tokensSavedAt: new Date().toISOString() }),
    saveCodeVerifier: (verifier) => update(source, { verifier }),
    codeVerifier: () => {
      const v = loadAll()[source]?.verifier;
      if (!v) throw new Error('no code verifier saved');
      return v;
    },
    redirectToAuthorization: (authorizationUrl) => {
      // The SDK prefers the scope the server advertises, which can
      // include write access. Force our own read-only scope onto the request.
      if (cfg.scope) authorizationUrl.searchParams.set('scope', cfg.scope);
      const requested = (authorizationUrl.searchParams.get('scope') ?? '').split(/\s+/);
      for (const bad of cfg.forbiddenScopes) {
        if (requested.includes(bad)) throw new Error(`refusing to request forbidden scope "${bad}"`);
      }
      console.log(`\nOpening your browser to sign in to ${source}.`);
      console.log(`Requested scope: ${authorizationUrl.searchParams.get('scope') ?? '(server default)'}`);
      spawn('open', [authorizationUrl.toString()], { stdio: 'ignore', detached: true }).unref();
    },
  };
}

/** Rewrites the scope in a dynamic client registration request to our read-only scope. */
function scopedFetch(cfg: SourceConfig): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (cfg.scope && init?.method === 'POST' && /\/register$/.test(new URL(url).pathname) && typeof init.body === 'string') {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      body.scope = cfg.scope;
      init = { ...init, body: JSON.stringify(body) };
    }
    return fetch(input, init);
  };
}

function waitForCallback(source: string, cfg: SourceConfig): Promise<string> {
  const redirect = new URL(redirectUrlFor(source, cfg));
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', redirect);
      if (url.pathname !== redirect.pathname) {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        code
          ? '<p>Signed in. You can close this tab and return to the terminal.</p>'
          : `<p>Sign-in did not complete: ${error ?? 'no code returned'}.</p>`,
      );
      server.close();
      if (code) resolve(code);
      else reject(new Error(`sign-in refused: ${error ?? 'no code returned'}`));
    });
    server.once('error', reject);
    server.listen(Number(redirect.port), '127.0.0.1');
    setTimeout(() => {
      server.close();
      reject(new Error('timed out after 5 minutes waiting for sign-in'));
    }, 5 * 60_000).unref();
  });
}

async function connect(source: string, cfg: SourceConfig): Promise<Client> {
  const provider = makeProvider(source, cfg);
  const newTransport = () =>
    new StreamableHTTPClientTransport(new URL(cfg.url), { authProvider: provider, fetch: scopedFetch(cfg) });
  const client = new Client({ name: 'portfolio-tracker', version: '0.1.0' });
  let transport = newTransport();
  try {
    await client.connect(transport);
  } catch (err) {
    if (!(err instanceof UnauthorizedError)) throw err;
    const code = await waitForCallback(source, cfg);
    await transport.finishAuth(code);
    transport = newTransport();
    await client.connect(transport);
  }
  return client;
}

function describeTokens(source: string, cfg: SourceConfig): void {
  const creds = loadAll()[source];
  const t = creds?.tokens;
  if (!t) return;
  const granted = (t.scope ?? '').split(/\s+/).filter(Boolean);
  console.log('\nToken (values not shown):');
  console.log(`  granted scope : ${t.scope ?? '(not reported)'}`);
  console.log(`  expires_in    : ${t.expires_in ?? '(not reported)'} seconds`);
  console.log(`  refresh token : ${t.refresh_token ? 'yes' : 'no'}`);
  console.log(`  saved at      : ${creds?.tokensSavedAt}`);
  for (const bad of cfg.forbiddenScopes) {
    console.log(`  "${bad}" scope  : ${granted.includes(bad) ? 'GRANTED - THIS IS A PROBLEM' : 'not granted'}`);
  }
}

// ---- redaction -------------------------------------------------------------

const SENSITIVE_KEY = /(user|client|account|email|phone|mobile|pan|dp_?id|bo_?id|folio|broker_?id|token|session|address|^name$|full_?name|first_?name|last_?name)/i;
/** Numeric fields that describe the market, not the user, and are safe to keep. */
const MARKET_KEY = /(price|ltp|close|open|high|low|nav|tick|lot|rate|multiplier|token|expiry|strike|^from$|^limit$|^total$|^returned$)/i;

/** Numeric fields that reveal the user's position even when they look like prices. */
const PERSONAL_NUM_KEY = /(average|avg|invest|pnl|value|quantity|qty|units|amount|cost)/i;

function redact(value: unknown, key = '', factor = 1): unknown {
  if (Array.isArray(value)) return value.map((v) => redact(v, key, 0.3 + Math.random() * 3));
  if (value && typeof value === 'object') {
    const f = factor === 1 ? 0.3 + Math.random() * 3 : factor;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k, f)]));
  }
  if (typeof value === 'string') {
    if (SENSITIVE_KEY.test(key)) return '<redacted>';
    // Text payloads that are themselves JSON get redacted structurally.
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.stringify(redact(JSON.parse(trimmed)), null, 2);
      } catch {
        /* not JSON */
      }
    }
    // Amounts written as text ("₹1,234.50", "12.5%"), and any figures in prose.
    const isNumber = /^[-+−]?\s*(₹|\$|INR|USD|Rs\.?)?\s*[-+−]?[\d,]*\.?\d+\s*%?$/i.test(trimmed);
    const isProse = trimmed.length > 80 || trimmed.includes('\n');
    if ((isNumber && (!MARKET_KEY.test(key) || PERSONAL_NUM_KEY.test(key))) || isProse) {
      return value.replace(/\d/g, () => String(1 + Math.floor(Math.random() * 9)));
    }
    return value;
  }
  if (typeof value === 'number') {
    if (SENSITIVE_KEY.test(key) && !MARKET_KEY.test(key)) return 0;
    if (MARKET_KEY.test(key) && !PERSONAL_NUM_KEY.test(key)) return value;
    // Quantities, values and P&L are personal: scramble them.
    if (value === 0) return 0;
    const scrambled = value * factor;
    return Number.isInteger(value) ? Math.max(1, Math.round(scrambled)) : Number(scrambled.toFixed(2));
  }
  return value;
}

// ---- main ------------------------------------------------------------------

async function main(): Promise<void> {
  const [source, mode, toolName, argJson, ...rest] = process.argv.slice(2);
  const cfg = source ? SOURCES[source] : undefined;
  if (!source || !cfg) {
    console.error('usage: connection-test <kite|indmoney|groww> [call <tool> <json-args> [--save <name>]]');
    process.exit(2);
  }

  const client = await connect(source, cfg);
  console.log(`\n${source}: connected`);
  describeTokens(source, cfg);

  if (mode === 'call' && toolName) {
    const args = argJson && argJson !== '--save' ? (JSON.parse(argJson) as Record<string, unknown>) : {};
    const result = await client.callTool({ name: toolName, arguments: args });
    const redacted = redact(result);
    const text = JSON.stringify(redacted, null, 2);
    console.log(`\n${toolName} result (redacted: personal fields masked, quantities and values scrambled):`);
    console.log(text.length > 6000 ? `${text.slice(0, 6000)}\n... (${text.length} chars total)` : text);
    const saveIdx = [argJson, ...rest].indexOf('--save');
    const saveName = saveIdx >= 0 ? [argJson, ...rest][saveIdx + 1] : undefined;
    if (saveName) {
      const dir = join(import.meta.dirname, '..', 'server', 'test', 'fixtures');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${saveName}.json`), `${text}\n`);
      console.log(`\nsaved redacted fixture: server/test/fixtures/${saveName}.json`);
    }
  } else if (mode === 'describe' && toolName) {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === toolName);
    console.log(JSON.stringify(tool, null, 1));
  } else {
    const { tools } = await client.listTools();
    console.log(`\n${tools.length} tools:`);
    for (const tool of tools) {
      const props = Object.keys((tool.inputSchema.properties ?? {}) as object);
      const required = (tool.inputSchema.required ?? []) as string[];
      const readOnly = tool.annotations?.readOnlyHint;
      console.log(`\n- ${tool.name}${readOnly === undefined ? '' : ` [readOnlyHint=${readOnly}]`}`);
      console.log(`    ${(tool.description ?? '').replace(/\s+/g, ' ').slice(0, 220)}`);
      console.log(`    args: ${props.map((p) => (required.includes(p) ? `${p}*` : p)).join(', ') || '(none)'}`);
    }
  }
  await client.close();
}

main().catch((err: unknown) => {
  console.error(`\nconnection test failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
