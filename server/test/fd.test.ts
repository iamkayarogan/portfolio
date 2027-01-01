import { describe, expect, test } from 'vitest';
import { openDb } from '../src/db.js';
import {
  DepositValidationError,
  depositMaturityValue,
  depositValue,
  validateDeposit,
  valueDeposit,
  type DepositTerms,
} from '../src/fd.js';
import { ensureDataPaths } from '../src/paths.js';
import { Repo } from '../src/repo.js';
import { harness, tempDir } from './helpers.js';

const fd = (over: Partial<DepositTerms> = {}): DepositTerms => ({
  bank: 'HDFC Bank',
  label: null,
  principal: 100_000,
  ratePct: 8,
  startDate: '2025-01-01',
  maturityDate: '2027-01-01',
  interestType: 'quarterly',
  ...over,
});

describe('current value', () => {
  test('Rs 1,00,000 at 8% quarterly is worth Rs 1,00,000 one year into a two-year term', () => {
    expect(depositValue(fd(), '2026-01-01')).toBe(100_000);
  });

  test('on the maturity date of a one-year term it is worth Rs 1,08,243.22', () => {
    expect(depositValue(fd({ maturityDate: '2026-01-01' }), '2026-01-01')).toBeCloseTo(108_243.22, 2);
  });

  test('no interest is counted on any day before maturity', () => {
    for (const date of ['2025-01-01', '2025-06-30', '2026-12-31']) {
      expect(depositValue(fd(), date)).toBe(100_000);
    }
  });

  test('interest paid out: value equals principal at every date', () => {
    for (const date of ['2025-01-01', '2026-06-30', '2030-01-01']) {
      expect(depositValue(fd({ interestType: 'payout' }), date)).toBe(100_000);
    }
  });

  test('a start date in the future values at principal', () => {
    expect(depositValue(fd({ startDate: '2030-01-01', maturityDate: '2031-01-01' }), '2026-01-01')).toBe(100_000);
  });
});

describe('maturity value', () => {
  test.each([
    ['monthly', 108_299.95],
    ['quarterly', 108_243.22],
    ['half_yearly', 108_160.0],
    ['yearly', 108_000.0],
    ['payout', 100_000.0],
  ] as const)('%s over a one-year term', (interestType, expected) => {
    expect(depositMaturityValue(fd({ interestType, maturityDate: '2026-01-01' }))).toBeCloseTo(expected, 2);
  });

  test('a part-year term uses actual days over 365', () => {
    const expected = 100_000 * 1.02 ** (4 * (73 / 365));
    expect(depositMaturityValue(fd({ maturityDate: '2025-03-15' }))).toBeCloseTo(expected, 6);
  });
});

describe('maturity', () => {
  const oneYear = { id: 1, ...fd({ maturityDate: '2026-01-01' }) };

  test('before maturity: reports maturity value and days remaining, counts no interest', () => {
    const v = valueDeposit(oneYear, '2025-12-02');
    expect(v.maturityValue).toBeCloseTo(108_243.22, 2);
    expect(v.daysToMaturity).toBe(30);
    expect(v).toMatchObject({ value: 100_000, accruedInterest: 0, dayChange: 0, matured: false });
  });

  test('on the maturity date: value becomes the maturity value, it is marked matured, and the interest is the day change', () => {
    const v = valueDeposit(oneYear, '2026-01-01');
    expect(v.value).toBe(v.maturityValue);
    expect(v.matured).toBe(true);
    expect(v.daysToMaturity).toBe(0);
    expect(v.dayChange).toBeCloseTo(8_243.22, 2);
    expect(v.accruedInterest).toBeCloseTo(8_243.22, 2);
  });

  test('after maturity: value stays at the maturity value, still marked matured, no further change', () => {
    const v = valueDeposit(oneYear, '2026-08-15');
    expect(v.value).toBe(v.maturityValue);
    expect(v.matured).toBe(true);
    expect(v.dayChange).toBe(0);
    expect(v.daysToMaturity).toBeLessThan(0);
  });
});

describe('validation', () => {
  const input = { ...fd(), label: '  Emergency fund ' };

  test('a valid deposit is accepted and trimmed', () => {
    expect(validateDeposit({ ...input, principal: '100000', ratePct: '8' })).toEqual({ ...fd(), label: 'Emergency fund' });
  });

  test.each([
    [{ maturityDate: '2025-01-01' }, 'maturityDate', /after the start date/],
    [{ maturityDate: '2024-06-01' }, 'maturityDate', /after the start date/],
    [{ principal: 0 }, 'principal', /more than zero/],
    [{ principal: -5 }, 'principal', /more than zero/],
    [{ ratePct: -1 }, 'ratePct', /negative/],
    [{ bank: '  ' }, 'bank', /required/],
    [{ startDate: '2025-02-30' }, 'startDate', /valid date/],
    [{ interestType: 'weekly' }, 'interestType', /interest/],
  ])('%j is rejected naming %s', (patch, field, message) => {
    try {
      validateDeposit({ ...input, ...patch });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(DepositValidationError);
      expect((err as DepositValidationError).field).toBe(field);
      expect((err as DepositValidationError).message).toMatch(message);
    }
  });

  test('a zero rate is allowed', () => {
    expect(validateDeposit({ ...input, ratePct: 0 }).ratePct).toBe(0);
  });
});

describe('storage', () => {
  test('deposits persist across a restart with the same terms', () => {
    const { db } = ensureDataPaths(tempDir());
    const first = openDb(db);
    const saved = new Repo(first).addDeposit(fd({ label: 'Tax saver' }));
    first.close();
    expect(new Repo(openDb(db)).deposits()).toEqual([saved]);
  });

  test('edit recomputes the maturity value; delete removes it from net worth', () => {
    const h = harness({ now: () => new Date('2026-01-01T06:00:00Z') });
    const d = h.repo.addDeposit(fd());
    const before = h.tracker.state().valuation;
    expect(before.totals).toMatchObject({ netWorth: 100_000, invested: 100_000, pnl: 0, dayChange: 0 });
    expect(before.deposits[0]!.maturityValue).toBeCloseTo(117_165.94, 2);
    h.repo.updateDeposit(d.id, fd({ ratePct: 4 }));
    expect(h.tracker.state().valuation.deposits[0]!.maturityValue).toBeCloseTo(108_285.67, 2);
    expect(h.repo.deleteDeposit(d.id)).toBe(true);
    expect(h.tracker.state().valuation.totals.netWorth).toBe(0);
    expect(h.repo.updateDeposit(999, fd())).toBeNull();
  });

  test('a matured deposit counts its interest in net worth and profit', () => {
    const h = harness({ now: () => new Date('2026-01-01T06:00:00Z') });
    h.repo.addDeposit(fd({ maturityDate: '2026-01-01' }));
    const { totals } = h.tracker.state().valuation;
    expect(totals.netWorth).toBeCloseTo(108_243.22, 2);
    expect(totals.pnl).toBeCloseTo(8_243.22, 2);
    expect(totals.dayChange).toBeCloseTo(8_243.22, 2);
  });

  test('deposits work with no source connected', () => {
    const h = harness({ now: () => new Date('2026-01-01T06:00:00Z') });
    h.repo.addDeposit(fd());
    const state = h.tracker.state();
    expect(state.sources.every((s) => s.state === 'disconnected')).toBe(true);
    expect(state.valuation.deposits).toHaveLength(1);
    expect(state.valuation.totals.incomplete).toBe(false);
    expect(h.kite.holdingsCalls + h.indmoney.holdingsCalls).toBe(0);
  });
});
