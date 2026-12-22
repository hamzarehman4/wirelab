/**
 * The Projects page's board: the Blink circuit drawn as a PCB. Pin D13 of header J1 runs through
 * R1 (220 Ω) to LED D1 and back to GND. While the LED is on, the signal path lights up with it,
 * on and off every half second as the Blink sketch does; with reduced motion it simply stays on.
 */
const SILK = "#9fb0c9";
const PAD = "#d9b45f";
const HOLE = "#0d1729";

// The live path, pin to pin. Bends are 45°, as a PCB router draws them.
const SIGNAL = ["M70 70 H130 L170 110 H190", "M270 110 H300 L348 158 H358"];
const RETURN = "M382 160 V200 L362 220 H160 L100 160 H70";

function Pad({ x, y, square = false }) {
  return (
    <g>
      {square ? <rect x={x - 7} y={y - 7} width="14" height="14" rx="1.5" fill={PAD} /> : <circle cx={x} cy={y} r="7.5" fill={PAD} />}
      <circle cx={x} cy={y} r="3" fill={HOLE} />
    </g>
  );
}

function Label({ x, y, children, anchor = "middle", size = 11 }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={size} fill={SILK} fontWeight="500" style={{ fontStretch: "112%", letterSpacing: "0.02em" }}>
      {children}
    </text>
  );
}

export default function BlinkBoard({ className = "" }) {
  const live = [...SIGNAL, RETURN];
  return (
    <svg viewBox="0 0 460 280" className={className} role="img" aria-label="An LED blinking on pin 13: the Blink example as a circuit board">
      <defs>
        <radialGradient id="wl-led-glow">
          <stop offset="0" stopColor="#e9fbff" stopOpacity="0.95" />
          <stop offset="0.25" stopColor="#00cffa" stopOpacity="0.55" />
          <stop offset="1" stopColor="#00cffa" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Copper that isn't part of this circuit, under the mask. */}
      <g fill="none" stroke="#00cffa" strokeOpacity="0.16" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M300 22 H392 L420 50 V96" />
        <path d="M318 40 H384 L400 56 V96" />
        <path d="M210 262 H300 L318 244 H440" />
      </g>
      <g fill={PAD} fillOpacity="0.5">
        <circle cx="420" cy="100" r="4" />
        <circle cx="400" cy="100" r="4" />
      </g>
      <circle cx="436" cy="244" r="4" fill={PAD} fillOpacity="0.5" />

      {/* The circuit's copper, dim while D13 is LOW... */}
      <g fill="none" stroke="#00cffa" strokeOpacity="0.32" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {live.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {/* ...and bright while it is HIGH. */}
      <g className="wl-blink" fill="none" stroke="#00cffa" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {live.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>

      {/* J1: the board's pin header. */}
      <rect x="58" y="56" width="24" height="118" rx="3" fill="none" stroke={SILK} strokeOpacity="0.7" strokeWidth="1.25" />
      <Label x={70} y={46}>J1</Label>
      {[
        ["D13", 70],
        ["D12", 100],
        ["5V", 130],
        ["GND", 160]
      ].map(([name, y]) => (
        <g key={name}>
          <Pad x={70} y={y} square={name === "D13"} />
          <Label x={50} y={y + 4} anchor="end">
            {name}
          </Label>
        </g>
      ))}

      {/* R1: 220 Ω. */}
      <rect x="203" y="100" width="54" height="20" rx="3" fill="none" stroke={SILK} strokeOpacity="0.7" strokeWidth="1.25" />
      <Pad x={190} y={110} />
      <Pad x={270} y={110} />
      <Label x={230} y={90}>R1</Label>
      <Label x={230} y={138}>220 Ω</Label>

      {/* D1: a 5 mm LED, flat side marking the cathode. */}
      <circle className="wl-blink" cx="370" cy="160" r="64" fill="url(#wl-led-glow)" />
      <path d="M392 148 A25 25 0 1 0 392 172 Z" fill="none" stroke={SILK} strokeOpacity="0.7" strokeWidth="1.25" />
      {/* Its legs sit in the pads; the lens covers them. */}
      <Pad x={358} y={160} />
      <Pad x={382} y={160} square />
      <circle cx="370" cy="160" r="17" fill="#1f3459" stroke="#2c4573" strokeWidth="1" />
      <circle className="wl-blink" cx="370" cy="160" r="17" fill="#bff3ff" />
      <Label x={370} y={124}>D1</Label>
    </svg>
  );
}
