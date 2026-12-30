interface Props {
  onAddDeposit: () => void;
}

/** Shown instead of empty tables before anything is connected or recorded. */
export function FirstRun({ onAddDeposit }: Props) {
  return (
    <section className="first-run" aria-labelledby="first-run-heading">
      <h2 id="first-run-heading">Start tracking your portfolio</h2>
      <p>
        Connect your accounts to pull in holdings and prices, and add any bank fixed deposits by hand. The tracker only
        ever reads: it cannot place or change orders. Everything stays on this computer.
      </p>
      <div className="first-actions">
        <a className="button primary" href="/auth/kite/start">
          Connect Zerodha
        </a>
        <a className="button primary" href="/auth/tickertape/start">
          Connect Tickertape
        </a>
        <button type="button" onClick={onAddDeposit}>
          Add a fixed deposit
        </button>
      </div>
      <ul className="hints">
        <li>Zerodha: Indian stocks, ETFs and mutual funds. Expect to sign in again about once a week.</li>
        <li>Tickertape: US ETFs, valued in rupees at the current USD/INR rate.</li>
        <li>Fixed deposits: their value is worked out from the rate and dates you enter.</li>
      </ul>
    </section>
  );
}
