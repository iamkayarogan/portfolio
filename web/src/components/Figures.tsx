import { ARROW, SIGN, direction, inrParts, signedPct } from '../format';

/** A summary number: the paise sit smaller than the whole part, on the same baseline. */
export function Figure({ value, prefix = '', symbol = true }: { value: number; prefix?: string; symbol?: boolean }) {
  const { whole, decimals } = inrParts(value);
  return (
    <span className="figure">
      {prefix}
      {symbol ? whole : whole.replace('₹', '')}
      <span className="decimals">.{decimals}</span>
    </span>
  );
}

/** A change in rupees with its percentage in a tinted badge. Always signed, so direction never rests on colour alone. */
export function Change({ amount, percent, plain = false }: { amount: number; percent: number | null; /** Without the arrow and rupee sign. */ plain?: boolean }) {
  const d = direction(Math.round(amount * 100));
  return (
    <span className={`change ${d}`}>
      <Figure value={amount} symbol={!plain} prefix={plain ? SIGN[d] : `${ARROW[d]} ${SIGN[d]}`.trimStart()} />{' '}
      {percent !== null && <span className={`pct-badge ${d}`}>{signedPct(percent)}</span>}
    </span>
  );
}
