import type { Logger } from '../log.js';
import { OperationNotAllowedError, type SourceId, type ToolCaller, type ToolResult } from './types.js';

/**
 * An approved read operation. Kite's tools are multi-purpose, so for Kite an
 * operation is a tool plus the exact `mode`; a tool name alone is not enough.
 */
export interface AllowedOperation {
  tool: string;
  mode?: string;
}

/**
 * The complete set of operations the tracker may perform. Nothing that places,
 * changes or cancels an order, or alters the account, may ever be added here.
 */
export const READ_ALLOWLIST: Record<SourceId, readonly AllowedOperation[]> = {
  kite: [
    { tool: 'portfolio', mode: 'holdings' },
    { tool: 'mutual_funds', mode: 'holdings' },
    { tool: 'market', mode: 'ohlc' },
  ],
  indmoney: [
    { tool: 'networth_holdings' },
    { tool: 'get_us_stocks_details' },
  ],
  groww: [
    { tool: 'get_equity_portfolio_holdings' },
    { tool: 'get_ltp' },
  ],
};

export function isAllowed(
  allowlist: readonly AllowedOperation[],
  tool: string,
  args: Record<string, unknown>,
): boolean {
  return allowlist.some(
    (op) => op.tool === tool && (op.mode === undefined ? !('mode' in args) : args.mode === op.mode),
  );
}

/** Wraps a caller so that anything off the allowlist is refused before any network call. */
export function guardCaller(
  source: SourceId,
  inner: ToolCaller,
  log: Logger,
  allowlist: readonly AllowedOperation[] = READ_ALLOWLIST[source],
): ToolCaller {
  return {
    async call(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
      if (!isAllowed(allowlist, tool, args)) {
        const err = new OperationNotAllowedError(source, tool, args.mode);
        log.warn(err.message);
        throw err;
      }
      return inner.call(tool, args);
    },
  };
}
