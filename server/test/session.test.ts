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

function session(source: 'kite' | 'tickertape' = 'tickertape') {
  const creds = new CredentialStore(ensureDataPaths(tempDir()).credentials);
  const s = new McpSession(source, ENDPOINTS[source], creds, `http://127.0.0.1:4700/auth/${source}/callback`, silentLogger);
  return { s, creds };
}

describe('read-only scope', () => {
  test('tickertape requests portfolio and market data, never trade', () => {
    const requested = (ENDPOINTS.tickertape.scope ?? '').split(' ');
    expect(requested.sort()).toEqual(['market_data', 'portfolio']);
    expect(requested).not.toContain('trade');
    expect(ENDPOINTS.tickertape.forbiddenScopes).toContain('trade');
  });

  test('a scope containing trade is refused', () => {
    expect(() => assertScopeAllowed(ENDPOINTS.tickertape, 'portfolio market_data trade')).toThrow(SignInFailedError);
    expect(() => assertScopeAllowed(ENDPOINTS.tickertape, 'portfolio market_data')).not.toThrow();
  });

  test('client registration is rewritten to the read-only scope', async () => {
    const seen: string[] = [];
    const inner = (async (_input: unknown, init?: RequestInit) => {
      seen.push(String(init?.body));
      return new Response('{}');
    }) as typeof fetch;
    await scopedFetch(ENDPOINTS.tickertape, inner)('https://auth.api.tickertape.in/oauth/register', {
      method: 'POST',
      body: JSON.stringify({ client_name: 'x', scope: 'market_data portfolio trade' }),
    });
    expect(JSON.parse(seen[0]!)).toEqual({ client_name: 'x', scope: 'portfolio market_data' });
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
    expect(creds.hasTokens('tickertape')).toBe(false);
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
