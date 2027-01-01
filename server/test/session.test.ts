import { afterEach, describe, expect, test, vi } from 'vitest';
import { CredentialStore } from '../src/credentials.js';
import { silentLogger } from '../src/log.js';
import { ensureDataPaths } from '../src/paths.js';
import {
  ENDPOINTS,
  McpSession,
  SignInFailedError,
  assertScopeAllowed,
  mapError,
  scopedFetch,
} from '../src/sources/session.js';
import { NeedsSignInError, RateLimitedError } from '../src/sources/types.js';
import { tempDir } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

function session(source: 'kite' | 'indmoney' | 'groww' = 'indmoney') {
  const creds = new CredentialStore(ensureDataPaths(tempDir()).credentials);
  const s = new McpSession(source, ENDPOINTS[source], creds, `http://127.0.0.1:4700/auth/${source}/callback`, silentLogger);
  return { s, creds };
}

describe('read-only scope', () => {
  test('indmoney requests read access to portfolio and market data, never write', () => {
    const requested = (ENDPOINTS.indmoney.scope ?? '').split(' ');
    expect(requested.sort()).toEqual(['market:read', 'portfolio:read']);
    expect(ENDPOINTS.indmoney.forbiddenScopes).toContain('insights:write');
  });

  test('a scope containing write access is refused', () => {
    expect(() => assertScopeAllowed(ENDPOINTS.indmoney, 'portfolio:read market:read insights:write')).toThrow(SignInFailedError);
    expect(() => assertScopeAllowed(ENDPOINTS.indmoney, 'portfolio:read market:read')).not.toThrow();
  });

  test('client registration is rewritten to the read-only scope', async () => {
    const seen: string[] = [];
    const inner = (async (_input: unknown, init?: RequestInit) => {
      seen.push(String(init?.body));
      return new Response('{}');
    }) as typeof fetch;
    await scopedFetch(ENDPOINTS.indmoney, inner)('https://mcp.indmoney.com/register', {
      method: 'POST',
      body: JSON.stringify({ client_name: 'x', scope: 'portfolio:read market:read insights:write' }),
    });
    expect(JSON.parse(seen[0]!)).toEqual({ client_name: 'x', scope: 'portfolio:read market:read' });
  });
});

describe('groww sign-in', () => {
  test('registers with the return address and client type Groww accepts, and passes the browser on to the app', async () => {
    const meta = {
      issuer: 'https://groww.in',
      authorization_endpoint: 'https://groww.in/oauth/authorize',
      token_endpoint: 'https://api.groww.in/oauth2/v1/token',
      registration_endpoint: 'https://api.groww.in/oauth2/v1/register',
      response_types_supported: ['code'],
      token_endpoint_auth_methods_supported: ['client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
    };
    let registered: Record<string, unknown> = {};
    const real = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith('http://127.0.0.1')) return real(input, init);
      if (url.includes('oauth-protected-resource')) {
        return Response.json({ resource: 'https://mcp.groww.in/', authorization_servers: ['https://api.groww.in/'] });
      }
      if (url.includes('oauth-authorization-server')) return Response.json(meta);
      if (url.endsWith('/register')) {
        registered = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({ ...registered, client_id: 'id', client_secret: 'made-up' }, { status: 201 });
      }
      return new Response('{}', { status: 401 });
    });
    const { s } = session('groww');
    const url = new URL((await s.startSignIn())!);
    try {
      expect(url.origin + url.pathname).toBe('https://groww.in/oauth/authorize');
      expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:52155/oauth/callback');
      expect(registered).toMatchObject({
        redirect_uris: ['http://localhost:52155/oauth/callback'],
        grant_types: ['authorization_code'],
        token_endpoint_auth_method: 'client_secret_basic',
      });
      const back = await fetch('http://127.0.0.1:52155/oauth/callback?code=c&state=s', { redirect: 'manual' });
      expect(back.headers.get('location')).toBe('http://127.0.0.1:4700/auth/groww/callback?code=c&state=s');
    } finally {
      await s.close();
    }
    await expect(fetch('http://127.0.0.1:52155/oauth/callback')).rejects.toThrow();
  });
});

describe('session handling', () => {
  test('with no tokens stored, a call needs sign-in and makes no network request', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const { s } = session('kite');
    await expect(s.call('portfolio', { mode: 'holdings' })).rejects.toBeInstanceOf(NeedsSignInError);
    expect(spy).not.toHaveBeenCalled();
  });

  test('a provider refusal fails the sign-in', async () => {
    const { s, creds } = session();
    await expect(s.finishSignIn({ error: 'access_denied' })).rejects.toThrow(/refused/);
    expect(creds.hasTokens('indmoney')).toBe(false);
  });

  test('a callback with no sign-in in progress is rejected', async () => {
    const { s } = session();
    await expect(s.finishSignIn({ code: 'abc', state: 'x' })).rejects.toBeInstanceOf(SignInFailedError);
  });

  test('errors are mapped to sign-in and rate-limit signals', () => {
    expect(mapError(Object.assign(new Error('HTTP 401'), { code: 401 }))).toBeInstanceOf(NeedsSignInError);
    expect(mapError(new Error('invalid_grant'))).toBeInstanceOf(NeedsSignInError);
    expect(mapError(Object.assign(new Error('slow down'), { code: 429 }))).toBeInstanceOf(RateLimitedError);
    expect(mapError(new Error('Too Many Requests'))).toBeInstanceOf(RateLimitedError);
    expect(mapError(new Error('socket hang up')).message).toBe('socket hang up');
  });
});
