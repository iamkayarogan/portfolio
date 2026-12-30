/**
 * Connection test for the two MCP servers (tasks 2.1 - 2.3).
 *
 *   npm run connection-test -- kite                      sign in, list tools
 *   npm run connection-test -- tickertape                sign in, list tools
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
}

const SOURCES: Record<string, SourceConfig> = {
  kite: { url: 'https://mcp.kite.trade/mcp', forbiddenScopes: [] },
  tickertape: {
    url: 'https://mcp.tickertape.in/mcp',
    scope: 'portfolio market_data',
    forbiddenScopes: ['trade'],
  },
};

const DATA_DIR = join(homedir(), 'Library', 'Application Support', 'portfolio-tracker');
const CRED_FILE = join(DATA_DIR, 'connection-test-credentials.json');

interface StoredCreds {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  tokensSavedAt?: string;
  verifier?: string;
}

function loadAll(): Record<string, StoredCreds> {
  if (!existsSync(CRED_FILE)) return {};
  return JSON.parse(readFileSync(CRED_FILE, 'utf8')) as Record<string, StoredCreds>;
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
  const redirectUrl = `http://127.0.0.1:${PORT}/auth/${source}/callback`;
  const clientMetadata: OAuthClientMetadata = {
    client_name: 'portfolio-tracker',
    redirect_uris: [redirectUrl],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...(cfg.scope ? { scope: cfg.scope } : {}),
  };
  return {
    get redirectUrl() {
      return redirectUrl;
    },
    get clientMetadata() {
      return clientMetadata;
    },
    clientInformation: () => loadAll()[source]?.client,
    saveClientInformation: (client) => update(source, { client }),
    tokens: () => loadAll()[source]?.tokens,
    saveTokens: (tokens) => update(source, { tokens, tokensSavedAt: new Date().toISOString() }),
    saveCodeVerifier: (verifier) => update(source, { verifier }),
    codeVerifier: () => {
      const v = loadAll()[source]?.verifier;
      if (!v) throw new Error('no code verifier saved');
      return v;
    },
    redirectToAuthorization: (authorizationUrl) => {
      // The SDK prefers the scope the server advertises, which for Tickertape
      // includes `trade`. Force our own read-only scope onto the request.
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

function waitForCallback(source: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
      if (url.pathname !== `/auth/${source}/callback`) {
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
    server.listen(PORT, '127.0.0.1');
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
    const code = await waitForCallback(source);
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
    console.error('usage: connection-test <kite|tickertape> [call <tool> <json-args> [--save <name>]]');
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
