/**
 * WireLab's mark: a chip with two signal waves. Same drawing as app/icon.svg.
 * `tone="dark"` is for the navy board band: a lighter chip body and silkscreen pins.
 */
export function LabMark({ size = 22, tone = "light" }) {
  const dark = tone === "dark";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path
        d="M11 3v3.5M14.33 3v3.5M17.67 3v3.5M21 3v3.5M11 25.5V29M14.33 25.5V29M17.67 25.5V29M21 25.5V29M3 11h3.5M3 14.33h3.5M3 17.67h3.5M3 21h3.5M25.5 11H29M25.5 14.33H29M25.5 17.67H29M25.5 21H29"
        stroke={dark ? "#9fb0c9" : "#14213c"}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect x="6" y="6" width="20" height="20" rx="4" fill={dark ? "#24375e" : "#14213c"} />
      <g fill="none" stroke="#00cffa" strokeWidth="1.8" strokeLinecap="round">
        <path d="M9 19.5c3 0 3.5-7 7-7s4 7 7 7" />
        <path d="M9 12.5c3 0 3.5 7 7 7 3 0 3.6-6.2 5.4-8.3" />
        <circle cx="22.4" cy="10" r="1.3" />
      </g>
    </svg>
  );
}

/** The name as the logo writes it: "Wire" in navy (white on the board band), "Lab" in cyan. */
export function LabWordmark({ className = "", tone = "light" }) {
  const dark = tone === "dark";
  return (
    <span className={`whitespace-nowrap font-bold tracking-tight ${className}`}>
      <span style={{ color: dark ? "#eef3f9" : "#14213c" }}>Wire</span>
      <span style={{ color: dark ? "#00cffa" : "#00b4da" }}>Lab</span>
    </span>
  );
}
