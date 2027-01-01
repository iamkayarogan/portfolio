import { useEffect, useState } from 'react';

function usePrefersReducedMotion(): boolean {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [reduced, setReduced] = useState(query?.matches ?? true);
  useEffect(() => {
    if (!query) return;
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return reduced;
}

// Circuit paths: each source runs with angled, rounded bends into one trunk.
const FEEDS = [
  'M106 44 H204 Q216 44 224 53 L292 194 Q302 210 320 210 H352',
  'M158 144 H214 Q226 144 234 152 L284 200 Q294 210 310 210 H352',
  'M158 244 H230 Q242 244 250 237 L276 218 Q286 210 300 210 H352',
  'M100 344 H196 Q208 344 216 335 L292 226 Q302 210 320 210 H352',
];
const TRUNK = 'M352 210 H548';
const GHOSTS = [
  'M0 40 H150 Q162 40 170 49 L214 104 Q222 114 236 114 H640',
  'M0 276 H60 Q72 276 80 285 L132 356 Q140 366 154 366 H470 Q484 366 492 357 L560 276 Q568 266 582 266 H640',
  'M250 0 V46 Q250 58 259 66 L330 128 Q338 136 352 136 H640',
  'M420 420 V352 Q420 340 429 332 L470 296',
];

interface TileProps {
  x: number;
  y: number;
  size: number;
  label: string;
  active: boolean;
  children: React.ReactNode;
}

/** A white inner tile inside a light frame with a hairline border. */
function Tile({ x, y, size, label, active, children }: TileProps) {
  return (
    <g opacity={active ? 1 : 0.45}>
      <rect x={x} y={y} width={size} height={size} rx="12" fill="#F8F8F8" stroke="#EEEEEE" strokeWidth="1" />
      <rect x={x + 5} y={y + 5} width={size - 10} height={size - 10} rx="8" fill="#FFFFFF" />
      <g
        transform={`translate(${x + size / 2 - 13} ${y + size / 2 - 13}) scale(1.0833)`}
        fill="none"
        stroke="#444444"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </g>
      <text x={x + size / 2} y={y + size + 20} textAnchor="middle" className="graphic-label">
        {label}
      </text>
    </g>
  );
}

interface Props {
  /** Which of the inputs currently feed the tracker. */
  active: { zerodha: boolean; groww: boolean; indmoney: boolean; deposits: boolean };
}

/** Sources flowing into the tracker. Decorative: the same facts are in the Accounts tab. */
export function HeroGraphic({ active }: Props) {
  const reduced = usePrefersReducedMotion();
  const flowing = [active.zerodha, active.groww, active.indmoney, active.deposits];
  const any = flowing.some(Boolean);

  return (
    <svg className="hero-graphic" viewBox="0 0 640 420" role="img" aria-label="Zerodha, Groww, INDmoney and fixed deposits flow into one net worth figure">
      <defs>
        {FEEDS.map((d, i) => (
          <path key={i} id={`hg-feed-${i}`} d={d} />
        ))}
        <path id="hg-trunk" d={TRUNK} />
      </defs>

      {/* Fainter circuit lines behind. */}
      <g fill="none" stroke="#9B9B9B" strokeWidth="1" opacity="0.16">
        {GHOSTS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>

      {/* Feeds and trunk. */}
      <g fill="none" strokeLinecap="round">
        {FEEDS.map((d, i) => (
          <path key={i} d={d} stroke="#9B9B9B" strokeWidth="1.25" opacity={flowing[i] ? 0.8 : 0.3} />
        ))}
        <path d={TRUNK} stroke="#5282EB" strokeWidth="2" opacity={any ? 1 : 0.35} />
      </g>

      {/* Data packets. */}
      {!reduced &&
        FEEDS.map((_, i) =>
          flowing[i] ? (
            <circle key={i} r="3" fill="#5282EB">
              <animateMotion dur="3.6s" begin={`${i * 1.1}s`} repeatCount="indefinite">
                <mpath href={`#hg-feed-${i}`} />
              </animateMotion>
            </circle>
          ) : null,
        )}
      {!reduced && any && (
        <rect x="-3.5" y="-3.5" width="7" height="7" rx="1.5" fill="#5282EB" transform="rotate(45)">
          <animateMotion dur="3.2s" begin="0.6s" repeatCount="indefinite" rotate="0">
            <mpath href="#hg-trunk" />
          </animateMotion>
        </rect>
      )}
      {reduced && (
        <g fill="#5282EB">
          <circle cx="258" cy="123.5" r="3" />
          <circle cx="259" cy="176" r="3" />
          <circle cx="263" cy="227.5" r="3" />
          <circle cx="254" cy="280.5" r="3" />
        </g>
      )}

      {/* Source tiles. */}
      <Tile x={46} y={14} size={60} label="Zerodha" active={active.zerodha}>
        <path d="M7 4v3M7 15v5M17 4v5M17 16v4M12 6v2M12 14v4" />
        <rect x="5" y="7" width="4" height="8" rx="1" />
        <rect x="10" y="8" width="4" height="6" rx="1" />
        <rect x="15" y="9" width="4" height="7" rx="1" />
      </Tile>
      <Tile x={98} y={114} size={60} label="Groww" active={active.groww}>
        <path d="M5 19V13M10 19V9M15 19v-8M20 19V5" />
      </Tile>
      <Tile x={98} y={214} size={60} label="INDmoney" active={active.indmoney}>
        <circle cx="12" cy="12" r="8" />
        <path d="M4 12h16M12 4c2.5 2.6 2.5 13.4 0 16M12 4c-2.5 2.6-2.5 13.4 0 16" />
      </Tile>
      <Tile x={40} y={314} size={60} label="Fixed deposits" active={active.deposits}>
        <path d="M4 10 12 5l8 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M4 19h16" />
      </Tile>

      {/* Central diamond. */}
      <g transform="translate(418 210)">
        <g transform="rotate(45)" fill="none" stroke="#9B9B9B">
          <rect x="-62" y="-62" width="124" height="124" rx="24" opacity="0.2" className="diamond-glow" />
          <rect x="-52" y="-52" width="104" height="104" rx="20" opacity="0.34" />
          <rect x="-42.5" y="-42.5" width="85" height="85" rx="16" fill="#FFFFFF" stroke="#5282EB" />
        </g>
        <g fill="none" stroke="#444444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" transform="translate(-14 -14) scale(1.1667)">
          <path d="M4 17 9.5 11.5l3.5 3.5L20 8" />
          <path d="M15 8h5v5" />
        </g>
      </g>

      {/* Product tile. */}
      <g>
        <rect x="548" y="172" width="76" height="76" rx="14" fill="#F8F8F8" stroke="#5282EB" strokeWidth="1.25" />
        <g fill="none" stroke="#444444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" transform="translate(571 195) scale(1.25)">
          <path d="M12 4a8 8 0 1 0 8 8h-8Z" />
          <path d="M15 4.6A8 8 0 0 1 19.4 9H15Z" />
        </g>
        <text x="586" y="268" textAnchor="middle" className="graphic-label">
          Net worth
        </text>
      </g>
    </svg>
  );
}
