import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { day, inr } from '../format';
import { ConfirmButton } from './ConfirmButton';
import { ApiError, type DepositInput, type DepositRow, type InterestType } from '../types';

const INTEREST_LABELS: Record<InterestType, string> = {
  monthly: 'Compounded monthly',
  quarterly: 'Compounded quarterly',
  half_yearly: 'Compounded half-yearly',
  yearly: 'Compounded yearly',
  payout: 'Paid out (not reinvested)',
};

export const MATURING_SOON_DAYS = 30;

type Draft = Record<keyof DepositInput, string>;

const EMPTY: Draft = {
  bank: '',
  label: '',
  principal: '',
  ratePct: '',
  startDate: '',
  maturityDate: '',
  interestType: 'quarterly',
};

const toDraft = (d: DepositRow): Draft => ({
  bank: d.bank,
  label: d.label ?? '',
  principal: String(d.principal),
  ratePct: String(d.ratePct),
  startDate: d.startDate,
  maturityDate: d.maturityDate,
  interestType: d.interestType,
});

interface FormProps {
  initial: Draft;
  submitLabel: string;
  onSubmit: (input: DepositInput) => Promise<unknown>;
  onCancel: () => void;
}

type FieldErrors = Partial<Record<keyof Draft, string>>;

/** Checks the form before it is sent, so each problem can be shown beside its own field. */
function validate(d: Draft): FieldErrors {
  const errors: FieldErrors = {};
  if (!d.bank.trim()) errors.bank = "Enter the bank's name.";
  const principal = Number(d.principal);
  if (d.principal.trim() === '' || !Number.isFinite(principal) || principal <= 0) {
    errors.principal = 'Enter a principal above zero.';
  }
  const rate = Number(d.ratePct);
  if (d.ratePct.trim() === '' || !Number.isFinite(rate) || rate < 0) {
    errors.ratePct = 'Enter an interest rate of zero or more.';
  }
  if (!d.startDate) errors.startDate = 'Enter the start date.';
  if (!d.maturityDate) errors.maturityDate = 'Enter the maturity date.';
  else if (d.startDate && d.maturityDate <= d.startDate) {
    errors.maturityDate = 'The maturity date must be after the start date.';
  }
  return errors;
}

function DepositForm({ initial, submitLabel, onSubmit, onCancel }: FormProps) {
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [focusFirstInvalid, setFocusFirstInvalid] = useState(0);

  useEffect(() => {
    if (focusFirstInvalid) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusFirstInvalid]);

  const set = (key: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problems = validate(draft);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) {
      setFocusFirstInvalid((n) => n + 1);
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        ...draft,
        bank: draft.bank.trim(),
        label: draft.label.trim() || null,
        principal: Number(draft.principal),
        ratePct: Number(draft.ratePct),
        interestType: draft.interestType as InterestType,
      });
    } catch (err) {
      setError({
        field: err instanceof ApiError ? err.field : undefined,
        message: err instanceof Error ? err.message : 'Could not save the deposit.',
      });
      setSaving(false);
    }
  }

  /** Wiring shared by every input: its id, and its error state and message when it has one. */
  const control = (key: keyof Draft) => ({
    id: `${uid}-${key}`,
    value: draft[key],
    onChange: set(key),
    'aria-invalid': fieldErrors[key] || error?.field === key ? (true as const) : undefined,
    'aria-describedby': fieldErrors[key] ? `${uid}-${key}-error` : undefined,
  });

  const field = (key: keyof Draft, label: string, input: ReactNode) => (
    <div className="field">
      <label htmlFor={`${uid}-${key}`}>{label}</label>
      {input}
      {fieldErrors[key] && (
        <span className="field-error" id={`${uid}-${key}-error`}>
          {fieldErrors[key]}
        </span>
      )}
    </div>
  );

  return (
    <form ref={form} className="deposit-form" onSubmit={submit} aria-label={submitLabel} noValidate>
      {field('bank', 'Bank', <input {...control('bank')} required />)}
      {field('label', 'Label (optional)', <input {...control('label')} />)}
      {field('principal', 'Principal (₹)', <input type="number" step="any" {...control('principal')} required />)}
      {field('ratePct', 'Interest rate (% a year)', <input type="number" step="any" {...control('ratePct')} required />)}
      {field('startDate', 'Start date', <input type="date" {...control('startDate')} required />)}
      {field('maturityDate', 'Maturity date', <input type="date" {...control('maturityDate')} required />)}
      {field(
        'interestType',
        'Interest',
        <select {...control('interestType')}>
          {Object.entries(INTEREST_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>,
      )}
      {error && (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={saving}>
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface Props {
  deposits: DepositRow[];
  /** Free-text filter from the search field. */
  query?: string;
  onAdd: (input: DepositInput) => Promise<unknown>;
  onUpdate: (id: number, input: DepositInput) => Promise<unknown>;
  onDelete: (id: number) => Promise<unknown>;
  /** Opens the add form straight away (used by the first-run screen). */
  startAdding?: boolean;
  /** Empties the search field; offered when a search matches nothing. */
  onClearSearch?: () => void;
}

export function Deposits({ deposits: all, query = '', onAdd, onUpdate, onDelete, startAdding = false, onClearSearch }: Props) {
  const [editing, setEditing] = useState<number | 'new' | null>(startAdding ? 'new' : null);
  const needle = query.trim().toLowerCase();
  const deposits = needle
    ? all.filter((d) => d.bank.toLowerCase().includes(needle) || (d.label ?? '').toLowerCase().includes(needle))
    : all;

  return (
    <section aria-labelledby="deposits-heading">
      <div className="section-head">
        <h2 id="deposits-heading">Fixed deposits</h2>
        {editing === null && (
          <button type="button" onClick={() => setEditing('new')}>
            Add fixed deposit
          </button>
        )}
      </div>

      {editing === 'new' && (
        <DepositForm
          initial={EMPTY}
          submitLabel="Add deposit"
          onSubmit={async (input) => {
            await onAdd(input);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {needle !== '' && deposits.length > 0 && (
        <p className="count" data-testid="deposits-count">
          Showing {deposits.length} of {all.length} deposits
        </p>
      )}
      {deposits.length === 0 ? (
        editing === null && (
          <p className="empty">
            {all.length === 0 ? 'No fixed deposits recorded.' : 'No deposits match your search.'}
            {all.length > 0 && onClearSearch && (
              <button type="button" className="link-button" onClick={onClearSearch}>
                Clear search
              </button>
            )}
          </p>
        )
      ) : (
        <div className="table-wrap">
          <table role="table" aria-labelledby="deposits-heading">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">Bank</th>
                <th scope="col" role="columnheader" className="num">Principal</th>
                <th scope="col" role="columnheader" className="num">Rate</th>
                <th scope="col" role="columnheader" className="num">Value today</th>
                <th scope="col" role="columnheader">Matures</th>
                <th scope="col" role="columnheader" className="num">Maturity value</th>
                <th scope="col" role="columnheader" className="num">Days left</th>
                <th scope="col" role="columnheader"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {deposits.map((d) =>
                editing === d.id ? (
                  <tr key={d.id} role="row">
                    <td colSpan={8} role="cell">
                      <DepositForm
                        initial={toDraft(d)}
                        submitLabel="Save changes"
                        onSubmit={async (input) => {
                          await onUpdate(d.id, input);
                          setEditing(null);
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr
                    key={d.id}
                    role="row"
                    data-testid="deposit-row"
                    className={d.matured ? 'matured' : d.daysToMaturity <= MATURING_SOON_DAYS ? 'soon' : ''}
                  >
                    <th scope="row" role="rowheader">
                      {d.bank}
                      {d.label && <span className="sub">{d.label}</span>}
                      {d.matured && <span className="badge warn">Matured</span>}
                      {!d.matured && d.daysToMaturity <= MATURING_SOON_DAYS && (
                        <span className="badge soon">Maturing soon</span>
                      )}
                    </th>
                    <td role="cell" data-label="Principal" className="num">{inr(d.principal)}</td>
                    <td role="cell" data-label="Rate" className="num">
                      {d.ratePct}%<span className="sub">{INTEREST_LABELS[d.interestType]}</span>
                    </td>
                    <td role="cell" data-label="Value today" className="num">{inr(d.value)}</td>
                    <td role="cell" data-label="Matures">{day(d.maturityDate)}</td>
                    <td role="cell" data-label="Maturity value" className="num">{inr(d.maturityValue)}</td>
                    <td role="cell" data-label="Days left" className="num">{d.matured ? '—' : d.daysToMaturity}</td>
                    <td role="cell" className="actions">
                      <button type="button" onClick={() => setEditing(d.id)} aria-label={`Edit ${d.bank} deposit`}>
                        Edit
                      </button>
                      <ConfirmButton
                        label="Delete"
                        ariaLabel={`Delete ${d.bank} deposit`}
                        className="danger"
                        question={`Delete the ${d.bank} deposit of ${inr(d.principal)}?`}
                        onConfirm={() => void onDelete(d.id)}
                      />
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
