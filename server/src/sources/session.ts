import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { CredentialStore } from '../credentials.js';
import type { Logger } from '../log.js';
import {
  NeedsSignInError,
  RateLimitedError,
  type SourceId,
  type ToolCaller,
  type ToolResult,
} from './types.js';

export interface SourceEndpoint {
  url: string;
  /** Scopes to request. Undefined leaves it to the server's default. */
  scope?: string;
  /** Scopes that must never be requested or held. */
  forbiddenScopes: readonly string[];
}

export const ENDPOINTS: Record<SourceId, SourceEndpoint> = {
  kite: { url: 'https://mcp.kite.trade/mcp', forbiddenScopes: [] },
  tickertape: {
    url: 'https://mcp.tickertape.in/mcp',
    scope: 'portfolio market_data',
    forbiddenScopes: ['trade'],
  },
};

export class SignInFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInFailedError';
  }
}

/** Throws if the scope string contains anything this source must never hold. */
export function assertScopeAllowed(endpoint: SourceEndpoint, scope: string | undefined | null): void {
  const held = (scope ?? '').split(/\s+/).filter(Boolean);
  for (const bad of endpoint.forbiddenScopes) {
    if (held.includes(bad)) throw new SignInFailedError(`refusing scope "${bad}": the tracker is read-only`);
  }
}

/**
 * One source's MCP connection and OAuth state. Plain program-to-server
 * traffic: no AI model takes part.
 */
export class McpSession implements ToolCaller {
  private client: Client | undefined;
  private pending: { transport: StreamableHTTPClientTransport; state: string } | undefined;
  private authorizationUrl: URL | undefined;

  constructor(
    readonly id: SourceId,
    private readonly endpoint: SourceEndpoint,
    private readonly creds: CredentialStore,
    private readonly redirectUrl: string,
    private readonly log: Logger,
  ) {}

  /** Begins browser sign-in. Returns the provider URL to send the user to, or null if already signed in. */
  async startSignIn(): Promise<string | null> {
    await this.closeClient();
    const state = randomBytes(16).toString('hex');
    this.creds.update(this.id, { state });
    this.authorizationUrl = undefined;
    const transport = this.newTransport(true);
    const client = newClient();
    try {
      await client.connect(transport);
      this.client = client;
      return null;
    } catch (err) {
      if (err instanceof UnauthorizedError && this.authorizationUrl) {
        this.pending = { transport, state };
        return (this.authorizationUrl as URL).toString();
      }
      throw err;
    }
  }

  /** Completes sign-in from the provider's redirect back to the app. */
  async finishSignIn(params: { code?: string; state?: string; error?: string }): Promise<void> {
    const pending = this.pending;
    this.pending = undefined;
    if (params.error) throw new SignInFailedError(`the provider refused the sign-in (${params.error})`);
    if (!pending) throw new SignInFailedError('no sign-in is in progress for this source');
    if (!params.code) throw new SignInFailedError('the provider returned no authorization code');
    if (params.state !== pending.state) throw new SignInFailedError('sign-in state did not match');
    await pending.transport.finishAuth(params.code);
    const tokens = this.creds.get(this.id).tokens as OAuthTokens | undefined;
    try {
      assertScopeAllowed(this.endpoint, tokens?.scope);
    } catch (err) {
      this.creds.update(this.id, { tokens: undefined });
      throw err;
    }
    this.creds.update(this.id, { verifier: undefined, state: undefined });
    this.log.info(`${this.id}: signed in`);
  }

  /** Abandons a sign-in that was started but not completed. */
  cancelSignIn(): void {
    this.pending = undefined;
  }

  async call(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
    const client = await this.connected();
    try {
      return (await client.callTool({ name: tool, arguments: args })) as ToolResult;
    } catch (err) {
      await this.closeClient();
      throw mapError(err);
    }
  }

  async close(): Promise<void> {
    this.pending = undefined;
    await this.closeClient();
  }

  private async connected(): Promise<Client> {
    if (this.client) return this.client;
    // Without tokens there is nothing to try: do not touch the network.
    if (!this.creds.hasTokens(this.id)) throw new NeedsSignInError();
    const client = newClient();
    try {
      await client.connect(this.newTransport(false));
    } catch (err) {
      throw mapError(err);
    }
    this.client = client;
    return client;
  }

  private async closeClient(): Promise<void> {
    const client = this.client;
    this.client = undefined;
    if (client) await client.close().catch(() => undefined);
  }

  private newTransport(interactive: boolean): StreamableHTTPClientTransport {
    return new StreamableHTTPClientTransport(new URL(this.endpoint.url), {
      authProvider: this.provider(interactive),
      fetch: scopedFetch(this.endpoint),
    });
  }

  private provider(interactive: boolean): OAuthClientProvider {
    const { id, creds, endpoint, redirectUrl } = this;
    const clientMetadata: OAuthClientMetadata = {
      client_name: 'portfolio-tracker',
      redirect_uris: [redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(endpoint.scope ? { scope: endpoint.scope } : {}),
    };
    return {
      get redirectUrl() {
        return redirectUrl;
      },
      get clientMetadata() {
        return clientMetadata;
      },
      state: () => creds.get(id).state ?? '',
      clientInformation: () => creds.get(id).client as OAuthClientInformationMixed | undefined,
      saveClientInformation: (client) => creds.update(id, { client: client as Record<string, unknown> }),
      tokens: () => creds.get(id).tokens as OAuthTokens | undefined,
      saveTokens: (tokens) => creds.update(id, { tokens: tokens as Record<string, unknown> }),
      saveCodeVerifier: (verifier) => creds.update(id, { verifier }),
      codeVerifier: () => {
        const verifier = creds.get(id).verifier;
        if (!verifier) throw new SignInFailedError('no sign-in is in progress for this source');
        return verifier;
      },
      invalidateCredentials: (scope) => {
        if (scope === 'all') creds.update(id, { client: undefined, tokens: undefined, verifier: undefined });
        else if (scope === 'client') creds.update(id, { client: undefined });
        else if (scope === 'tokens') creds.update(id, { tokens: undefined });
        else if (scope === 'verifier') creds.update(id, { verifier: undefined });
      },
      redirectToAuthorization: (url) => {
        // Background work must never start a sign-in by itself.
        if (!interactive) throw new NeedsSignInError();
        // The SDK prefers the scope the server advertises, which for Tickertape
        // includes `trade`. Force our own read-only scope onto the request.
        if (endpoint.scope) url.searchParams.set('scope', endpoint.scope);
        assertScopeAllowed(endpoint, url.searchParams.get('scope'));
        this.authorizationUrl = url;
      },
    };
  }
}

function newClient(): Client {
  return new Client({ name: 'portfolio-tracker', version: '0.1.0' });
}

/** Rewrites the scope in a dynamic client registration request to our read-only scope. */
export function scopedFetch(endpoint: SourceEndpoint, inner: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (
      endpoint.scope &&
      init?.method === 'POST' &&
      typeof init.body === 'string' &&
      /\/register$/.test(new URL(url).pathname)
    ) {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      body.scope = endpoint.scope;
      init = { ...init, body: JSON.stringify(body) };
    }
    return inner(input, init);
  };
}

export function mapError(err: unknown): Error {
  if (err instanceof NeedsSignInError || err instanceof RateLimitedError) return err;
  if (err instanceof UnauthorizedError) return new NeedsSignInError();
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  if (code === 401 || /\b401\b|unauthorized|invalid_grant|invalid_token/i.test(message)) {
    return new NeedsSignInError();
  }
  if (code === 429 || /\b429\b|too many requests|rate.?limit/i.test(message)) {
    return new RateLimitedError(message);
  }
  return err instanceof Error ? err : new Error(message);
}
