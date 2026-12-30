import { useState, type FormEvent } from 'react';
import { day, inr } from '../format';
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

function DepositForm({ initial, submitLabel, onSubmit, onCancel }: FormProps) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (key: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        ...draft,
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

  const invalid = (field: string) => (error?.field === field ? { 'aria-invalid': true as const } : {});

  return (
    <form className="deposit-form" onSubmit={submit} aria-label={submitLabel}>
      <label>
        Bank
        <input value={draft.bank} onChange={set('bank')} required {...invalid('bank')} />
      </label>
      <label>
        Label (optional)
        <input value={draft.label} onChange={set('label')} />
      </label>
      <label>
        Principal (₹)
        <input type="number" step="any" value={draft.principal} onChange={set('principal')} required {...invalid('principal')} />
      </label>
      <label>
        Interest rate (% a year)
        <input type="number" step="any" value={draft.ratePct} onChange={set('ratePct')} required {...invalid('ratePct')} />
      </label>
      <label>
        Start date
        <input type="date" value={draft.startDate} onChange={set('startDate')} required {...invalid('startDate')} />
      </label>
      <label>
        Maturity date
        <input type="date" value={draft.maturityDate} onChange={set('maturityDate')} required {...invalid('maturityDate')} />
      </label>
      <label>
        Interest
        <select value={draft.interestType} onChange={set('interestType')}>
          {Object.entries(INTEREST_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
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
  onAdd: (input: DepositInput) => Promise<unknown>;
  onUpdate: (id: number, input: DepositInput) => Promise<unknown>;
  onDelete: (id: number) => Promise<unknown>;
  /** Opens the add form straight away (used by the first-run screen). */
  startAdding?: boolean;
  confirm?: (message: string) => boolean;
}

export function Deposits({ deposits, onAdd, onUpdate, onDelete, startAdding = false, confirm = window.confirm }: Props) {
  const [editing, setEditing] = useState<number | 'new' | null>(startAdding ? 'new' : null);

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

      {deposits.length === 0 ? (
        editing === null && <p className="empty">No fixed deposits recorded.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Bank</th>
                <th scope="col" className="num">Principal</th>
                <th scope="col" className="num">Rate</th>
                <th scope="col" className="num">Value today</th>
                <th scope="col">Matures</th>
                <th scope="col" className="num">Maturity value</th>
                <th scope="col" className="num">Days left</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {deposits.map((d) =>
                editing === d.id ? (
                  <tr key={d.id}>
                    <td colSpan={8}>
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
                    data-testid="deposit-row"
                    className={d.matured ? 'matured' : d.daysToMaturity <= MATURING_SOON_DAYS ? 'soon' : ''}
                  >
                    <th scope="row">
                      {d.bank}
                      {d.label && <span className="sub">{d.label}</span>}
                      {d.matured && <span className="badge warn">Matured</span>}
                      {!d.matured && d.daysToMaturity <= MATURING_SOON_DAYS && (
                        <span className="badge soon">Maturing soon</span>
                      )}
                    </th>
                    <td className="num">{inr(d.principal)}</td>
                    <td className="num">
                      {d.ratePct}%<span className="sub">{INTEREST_LABELS[d.interestType]}</span>
                    </td>
                    <td className="num">{inr(d.value)}</td>
                    <td>{day(d.maturityDate)}</td>
                    <td className="num">{inr(d.maturityValue)}</td>
                    <td className="num">{d.matured ? '—' : d.daysToMaturity}</td>
                    <td className="actions">
                      <button type="button" onClick={() => setEditing(d.id)} aria-label={`Edit ${d.bank} deposit`}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="danger"
                        aria-label={`Delete ${d.bank} deposit`}
                        onClick={() => {
                          if (confirm(`Delete the ${d.bank} deposit of ${inr(d.principal)}?`)) void onDelete(d.id);
                        }}
                      >
                        Delete
                      </button>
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
