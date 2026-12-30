import { describe, expect, test } from 'vitest';
import { openDb } from '../src/db.js';
import {
  DepositValidationError,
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

describe('accrued value', () => {
  test('Rs 1,00,000 at 8% compounded quarterly is Rs 1,08,243.22 after one year', () => {
    expect(depositValue(fd(), '2026-01-01')).toBeCloseTo(108_243.22, 2);
  });

  test.each([
    ['monthly', 108_299.95],
    ['half_yearly', 108_160.0],
    ['yearly', 108_000.0],
  ] as const)('%s compounding after one year', (interestType, expected) => {
    expect(depositValue(fd({ interestType }), '2026-01-01')).toBeCloseTo(expected, 2);
  });

  test('part-year growth uses actual days over 365', () => {
    const expected = 100_000 * 1.02 ** (4 * (73 / 365));
    expect(depositValue(fd(), '2025-03-15')).toBeCloseTo(expected, 6);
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

describe('maturity', () => {
  test('before maturity: reports maturity value and days remaining', () => {
    const v = valueDeposit({ id: 1, ...fd({ maturityDate: '2026-01-01' }) }, '2025-12-02');
    expect(v.maturityValue).toBeCloseTo(108_243.22, 2);
    expect(v.daysToMaturity).toBe(30);
    expect(v.matured).toBe(false);
    expect(v.accruedInterest).toBeCloseTo(v.value - 100_000, 6);
    expect(v.dayChange).toBeGreaterThan(0);
  });

  test('after maturity: value stops at the maturity value and it is marked matured', () => {
    const v = valueDeposit({ id: 1, ...fd({ maturityDate: '2026-01-01' }) }, '2026-08-15');
    expect(v.value).toBeCloseTo(108_243.22, 2);
    expect(v.value).toBe(v.maturityValue);
    expect(v.matured).toBe(true);
    expect(v.dayChange).toBe(0);
    expect(v.daysToMaturity).toBeLessThan(0);
  });

  test('on the maturity date itself it is not yet marked matured', () => {
    expect(valueDeposit({ id: 1, ...fd({ maturityDate: '2026-01-01' }) }, '2026-01-01').matured).toBe(false);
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

  test('edit recomputes value; delete removes it from net worth', () => {
    const h = harness({ now: () => new Date('2026-01-01T06:00:00Z') });
    const d = h.repo.addDeposit(fd());
    expect(h.tracker.state().valuation.totals.netWorth).toBeCloseTo(108_243.22, 2);
    h.repo.updateDeposit(d.id, fd({ ratePct: 4 }));
    expect(h.tracker.state().valuation.totals.netWorth).toBeCloseTo(104_060.4, 2);
    expect(h.repo.deleteDeposit(d.id)).toBe(true);
    expect(h.tracker.state().valuation.totals.netWorth).toBe(0);
    expect(h.repo.updateDeposit(999, fd())).toBeNull();
  });

  test('deposits work with no source connected', () => {
    const h = harness({ now: () => new Date('2026-01-01T06:00:00Z') });
    h.repo.addDeposit(fd());
    const state = h.tracker.state();
    expect(state.sources.every((s) => s.state === 'disconnected')).toBe(true);
    expect(state.valuation.deposits).toHaveLength(1);
    expect(state.valuation.totals.incomplete).toBe(false);
    expect(h.kite.holdingsCalls + h.tickertape.holdingsCalls).toBe(0);
  });
});
