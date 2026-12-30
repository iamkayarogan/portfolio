import { addDays, daysBetween, isValidDate } from './time.js';

export const INTEREST_TYPES = ['monthly', 'quarterly', 'half_yearly', 'yearly', 'payout'] as const;
export type InterestType = (typeof INTEREST_TYPES)[number];

const PERIODS_PER_YEAR: Record<Exclude<InterestType, 'payout'>, number> = {
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
};

export interface DepositTerms {
  bank: string;
  label: string | null;
  principal: number;
  /** Annual rate in percent, e.g. 7.25. */
  ratePct: number;
  startDate: string;
  maturityDate: string;
  interestType: InterestType;
}

export interface Deposit extends DepositTerms {
  id: number;
}

/**
 * Value of a deposit on a date (YYYY-MM-DD). Compounding deposits grow at the
 * annual rate, compounded at the chosen frequency, over actual days / 365.
 * Growth stops at maturity. Paid-out deposits stay at principal.
 */
export function depositValue(terms: DepositTerms, onDate: string): number {
  if (terms.interestType === 'payout') return terms.principal;
  const until = onDate > terms.maturityDate ? terms.maturityDate : onDate;
  const days = daysBetween(terms.startDate, until);
  if (days <= 0) return terms.principal;
  const n = PERIODS_PER_YEAR[terms.interestType];
  return terms.principal * (1 + terms.ratePct / 100 / n) ** (n * (days / 365));
}

export interface DepositValuation extends Deposit {
  value: number;
  accruedInterest: number;
  maturityValue: number;
  /** Negative once the maturity date has passed. */
  daysToMaturity: number;
  matured: boolean;
  /** Interest accrued today. */
  dayChange: number;
}

export function valueDeposit(deposit: Deposit, today: string): DepositValuation {
  const value = depositValue(deposit, today);
  return {
    ...deposit,
    value,
    accruedInterest: value - deposit.principal,
    maturityValue: depositValue(deposit, deposit.maturityDate),
    daysToMaturity: daysBetween(today, deposit.maturityDate),
    matured: today > deposit.maturityDate,
    dayChange: value - depositValue(deposit, addDays(today, -1)),
  };
}

export class DepositValidationError extends Error {
  constructor(
    readonly field: keyof DepositTerms,
    message: string,
  ) {
    super(message);
    this.name = 'DepositValidationError';
  }
}

/** Checks user input and returns clean terms, or throws naming the bad field. */
export function validateDeposit(input: unknown): DepositTerms {
  const raw = (input ?? {}) as Record<string, unknown>;
  const bank = typeof raw.bank === 'string' ? raw.bank.trim() : '';
  if (!bank) throw new DepositValidationError('bank', 'Bank name is required.');
  const principal = Number(raw.principal);
  if (raw.principal === '' || raw.principal == null || !Number.isFinite(principal) || principal <= 0) {
    throw new DepositValidationError('principal', 'Principal must be more than zero.');
  }
  const ratePct = Number(raw.ratePct);
  if (raw.ratePct === '' || raw.ratePct == null || !Number.isFinite(ratePct) || ratePct < 0) {
    throw new DepositValidationError('ratePct', 'Interest rate cannot be negative.');
  }
  if (!isValidDate(raw.startDate)) throw new DepositValidationError('startDate', 'Start date is not a valid date.');
  if (!isValidDate(raw.maturityDate)) {
    throw new DepositValidationError('maturityDate', 'Maturity date is not a valid date.');
  }
  if (raw.maturityDate <= raw.startDate) {
    throw new DepositValidationError('maturityDate', 'Maturity date must be after the start date.');
  }
  if (!INTEREST_TYPES.includes(raw.interestType as InterestType)) {
    throw new DepositValidationError('interestType', 'Choose how interest is paid.');
  }
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : null;
  return {
    bank,
    label,
    principal,
    ratePct,
    startDate: raw.startDate,
    maturityDate: raw.maturityDate,
    interestType: raw.interestType as InterestType,
  };
}
