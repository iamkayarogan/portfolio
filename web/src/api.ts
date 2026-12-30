import { ApiError, type Api, type AppState, type Snapshot } from './types';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.message ?? data.error ?? `Request failed (${res.status})`),
      typeof data.field === 'string' ? data.field : undefined,
    );
  }
  return data as T;
}

export const api: Api = {
  subscribe(onState, onError) {
    // One long-lived connection: the server pushes each new valuation, and
    // uses the open connection to know a dashboard is watching.
    const events = new EventSource('/api/events');
    events.onmessage = (e) => {
      onError(null);
      onState(JSON.parse(e.data as string) as AppState);
    };
    events.onerror = () => onError('Lost contact with the tracker. Retrying…');
    return () => events.close();
  },
  refresh: () => request('POST', '/api/refresh'),
  addDeposit: (input) => request('POST', '/api/deposits', input),
  updateDeposit: (id, input) => request('PUT', `/api/deposits/${id}`, input),
  deleteDeposit: (id) => request('DELETE', `/api/deposits/${id}`),
  setClass: (instrumentKey, assetClass) => request('PUT', '/api/holdings/class', { instrumentKey, class: assetClass }),
  disconnect: (source) => request('POST', `/api/sources/${source}/disconnect`),
  history: async (period) =>
    (await request<{ snapshots: Snapshot[] }>('GET', `/api/history?period=${period}`)).snapshots,
};
