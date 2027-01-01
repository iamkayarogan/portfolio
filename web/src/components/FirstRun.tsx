import type { ReactNode } from 'react';
import { ExternalIcon } from './Icons';

interface Props {
  onAddDeposit: () => void;
  /** Shown in the right-hand panel: the deposit form once the user asks for it. */
  panel?: ReactNode;
}

/** Shown instead of empty tables before anything is connected or recorded. */
export function FirstRun({ onAddDeposit, panel }: Props) {
  return (
    <div className="first-run">
      <ol className="steps">
        <li>
          <span className="numeral">1</span>
          <div>
            <h3>Connect Zerodha</h3>
            <p>Indian stocks, ETFs and mutual funds. Expect to sign in again about once a week.</p>
            <a className="button dark" href="/auth/kite/start">
              Connect Zerodha
              <ExternalIcon size={15} />
            </a>
          </div>
        </li>
        <li>
          <span className="numeral">2</span>
          <div>
            <h3>Connect INDmoney</h3>
            <p>US ETFs, valued in rupees at the current USD/INR rate.</p>
            <a className="button dark" href="/auth/indmoney/start">
              Connect INDmoney
              <ExternalIcon size={15} />
            </a>
          </div>
        </li>
        <li>
          <span className="numeral">3</span>
          <div>
            <h3>Connect Groww</h3>
            <p>Indian stocks and ETFs. Groww doesn't share mutual funds, and asks you to sign in again each day.</p>
            <a className="button dark" href="/auth/groww/start">
              Connect Groww
              <ExternalIcon size={15} />
            </a>
          </div>
        </li>
        <li>
          <span className="numeral">4</span>
          <div>
            <h3>Add your fixed deposits</h3>
            <p>Counted at the amount you deposited until they mature, then at their maturity value.</p>
            <button type="button" className="button light" onClick={onAddDeposit}>
              Add a fixed deposit
            </button>
          </div>
        </li>
      </ol>
      <div className="panel">
        <div className="card">
          {panel ?? (
            <>
              <h3>Read-only, and it stays on this computer</h3>
              <p>
                The tracker only ever reads from your accounts: it cannot place or change orders. You sign in on each
                provider's own page, never here.
              </p>
              <p>You can do these steps in any order, and skip any you don't need.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
