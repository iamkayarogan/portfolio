import { useEffect, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { day, inr } from '../format';
import type { Period, Snapshot } from '../types';

const PERIOD_LABELS: Record<Period, string> = { '1m': '1 month', '3m': '3 months', '1y': '1 year', all: 'All' };

export interface ChartPoint {
  date: string;
  /** Null on a day with no snapshot, so the line breaks there. */
  netWorth: number | null;
}

/**
 * One point per calendar day from the first snapshot to the last. Days with no
 * snapshot get a null, so they are drawn as a gap and never as a value.
 */
export function withGaps(snapshots: Snapshot[]): ChartPoint[] {
  if (snapshots.length === 0) return [];
  const byDate = new Map(snapshots.map((s) => [s.date, s.netWorth]));
  const points: ChartPoint[] = [];
  const end = Date.parse(`${snapshots.at(-1)!.date}T00:00:00Z`);
  for (let t = Date.parse(`${snapshots[0]!.date}T00:00:00Z`); t <= end; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    points.push({ date, netWorth: byDate.get(date) ?? null });
  }
  return points;
}

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

interface Props {
  load: (period: Period) => Promise<Snapshot[]>;
  /** Changes whenever the portfolio is revalued, so today's point stays current. */
  refreshKey: string;
}

export function HistoryChart({ load, refreshKey }: Props) {
  const [period, setPeriod] = useState<Period>('3m');
  const [snapshots, setSnapshots] = useState<Snapshot[] | null>(null);

  useEffect(() => {
    let current = true;
    load(period)
      .then((s) => current && setSnapshots(s))
      .catch(() => current && setSnapshots([]));
    return () => {
      current = false;
    };
  }, [load, period, refreshKey]);

  const points = withGaps(snapshots ?? []);
  const recorded = snapshots?.length ?? 0;

  return (
    <section aria-labelledby="history-heading">
      <div className="section-head">
        <h2 id="history-heading">Net worth over time</h2>
        <div className="periods" role="group" aria-label="Period">
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
      </div>
      {snapshots === null ? (
        <p className="empty">Loading…</p>
      ) : recorded < 2 ? (
        <p className="empty" data-testid="history-empty">
          History builds up from daily use: the tracker records one value for each day it runs. Come back tomorrow to
          see the line begin.
        </p>
      ) : (
        <div className="chart" data-testid="history-chart" data-points={recorded} data-gaps={points.length - recorded}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d: string) => day(d).replace(/ \d{4}$/, '')} minTickGap={48} stroke="var(--muted)" />
              <YAxis
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => `₹${compact.format(v)}`}
                width={64}
                stroke="var(--muted)"
              />
              <Tooltip
                formatter={(v) => [inr(Number(v)), 'Net worth']}
                labelFormatter={(d) => day(String(d))}
                contentStyle={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 8 }}
              />
              <Line
                type="monotone"
                dataKey="netWorth"
                stroke="var(--accent)"
                strokeWidth={2}
                connectNulls={false}
                dot={recorded <= 90 ? { r: 2 } : false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
