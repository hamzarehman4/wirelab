"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { SCH, layoutSchematic } from "../lib/schematic";

const INK = "rgb(var(--slate-800))";
const SOFT = "rgb(var(--slate-500))";
const PICK = "rgb(var(--blue-600))";

/** Symbols, drawn 48 wide around y = 0 between the two leads. */
function Symbol({ kind, flip }) {
  const t = flip ? "translate(48 0) scale(-1 1)" : undefined;
  switch (kind) {
    case "resistor":
      return <path d="M0 0h6l3-6 6 12 6-12 6 12 6-12 6 12 3-6h6" />;
    case "ldr":
      return (
        <g>
          <path d="M0 0h6l3-6 6 12 6-12 6 12 6-12 6 12 3-6h6" />
          <path d="M10 -20l7 9M15 -22l7 9M17 -11l0 -4M17 -11l-4 -1M22 -13l0 -4M22 -13l-4 -1" />
        </g>
      );
    case "led":
    case "diode":
      return (
        <g transform={t}>
          <path d="M0 0h16M32 0h16M32 -8v16" />
          <path d="M16 -8v16l16 -8z" fill="rgb(var(--surface))" />
          {kind === "led" ? <path d="M27 -10l6 -7M32 -12l6 -7M33 -17l0 4M33 -17l-4 1M38 -19l0 4M38 -19l-4 1" /> : null}
        </g>
      );
    case "button":
      return (
        <g>
          <path d="M0 0h12M36 0h12M12 -9h24M24 -9v-6M20 -15h8" />
          <circle cx="14" cy="0" r="2" fill="rgb(var(--surface))" />
          <circle cx="34" cy="0" r="2" fill="rgb(var(--surface))" />
        </g>
      );
    case "capacitor":
      return <path d="M0 0h20M28 0h20M20 -9v18M28 -9v18" />;
    case "buzzer":
      return (
        <g>
          <path d="M0 0h14M34 0h14" />
          <rect x="14" y="-8" width="20" height="16" fill="rgb(var(--surface))" />
          <path d="M18 -8a6 6 0 0 1 12 0" />
        </g>
      );
    default:
      return (
        <g>
          <path d="M0 0h10M38 0h10" />
          <rect x="10" y="-8" width="28" height="16" fill="rgb(var(--surface))" />
        </g>
      );
  }
}

/**
 * The circuit as a schematic: read-only, click a part to select it. Same handle as the bench views
 * (zoomBy / fitView), so the toolbar and shortcuts work here too.
 */
const NO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };

const SchematicView = forwardRef(function SchematicView({ circuit, netlist, selection, onSelect, className = "", interactive = true, insets = NO_INSETS }, ref) {
  const sch = useMemo(() => layoutSchematic(circuit, netlist), [circuit, netlist]);
  const [zoom, setZoom] = useState(1);
  const boxRef = useRef(null);
  const fit = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    const z = Math.min((el.clientWidth - insets.left - insets.right - 32) / sch.width, (el.clientHeight - insets.top - insets.bottom - 110) / sch.height, 1.6);
    setZoom(Math.max(0.3, z));
  }, [sch.width, sch.height, insets.left, insets.right, insets.top, insets.bottom]);
  useImperativeHandle(ref, () => ({
    zoomBy: (k) => setZoom((z) => Math.min(4, Math.max(0.25, z * k))),
    fitView: fit,
    centerWorld: () => null,
    cancelDraft: () => false
  }), [fit]);
  const fitted = useRef(false);
  useEffect(() => {
    if (!interactive || fitted.current) return;
    fitted.current = true;
    fit();
  }, [fit, interactive]);

  const picked = new Set(selection?.parts || []);
  const empty = !sch.board && !sch.rows.length && !sch.modules.length;
  const svg = (
    <svg
      viewBox={`0 0 ${sch.width} ${sch.height}`}
      width={interactive ? sch.width * zoom : "100%"}
      height={interactive ? sch.height * zoom : undefined}
      style={interactive ? undefined : { maxWidth: Math.round(sch.width * 1.15) }}
      className="block bg-surface"
      fontFamily="ui-sans-serif, system-ui, sans-serif"
      role="img"
      aria-label="Schematic of the circuit"
      data-schematic
    >
      <g stroke={INK} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {sch.board ? (
          <g data-sch-board>
            <rect x={sch.board.x} y={sch.board.y} width={sch.board.w} height={sch.board.h} rx="4" fill="rgb(var(--slate-50))" />
            <text x={sch.board.x + 8} y={sch.board.y + 16} fontSize="11" fontWeight="600" fill={INK} stroke="none">
              {sch.board.name}
            </text>
            {sch.board.pins.map((p) => {
              const hasRow = sch.rows.some((r) => r.start.pin === p.id);
              return (
                <g key={p.id}>
                  <path d={`M${sch.board.x + sch.board.w} ${p.y}h${hasRow ? SCH.pinGap : 10}`} />
                  <text x={sch.board.x + sch.board.w - 6} y={p.y + 4} fontSize="11" textAnchor="end" fill={INK} stroke="none">
                    {p.id}
                  </text>
                </g>
              );
            })}
          </g>
        ) : null}

        {sch.rows.map((r, ri) => {
          const from = r.start.branch != null ? sch.rows[r.start.branch] : null;
          return (
            <g key={ri}>
              {from ? (
                <>
                  <path d={`M${r.x - 10} ${from.y}V${r.y}h10`} />
                  <circle cx={r.x - 10} cy={from.y} r="2.5" fill={INK} />
                </>
              ) : null}
              {r.start.label ? (
                <text x={r.x - 4} y={r.y + 4} fontSize="11" fontWeight="600" textAnchor="end" fill={INK} stroke="none">
                  {r.start.label}
                </text>
              ) : null}
              {r.items.map((it, ii) => {
                if (it.kind === "part") {
                  const on = picked.has(it.id);
                  return (
                    <g
                      key={ii}
                      transform={`translate(${it.x} ${r.y})`}
                      onClick={onSelect ? (e) => onSelect(it.id, e.shiftKey || e.metaKey) : undefined}
                      style={onSelect ? { cursor: "pointer" } : undefined}
                      stroke={on ? PICK : INK}
                      data-sch-part={it.id}
                    >
                      <title>{`${it.title}: ${it.name}`}</title>
                      <rect x="0" y="-22" width={SCH.partW} height="44" fill="transparent" stroke="none" />
                      <path d="M0 0h28M76 0h28" />
                      <g transform="translate(28 0)">
                        <Symbol kind={it.symbol} flip={it.flip} />
                      </g>
                      <text x={it.symbol === "led" || it.symbol === "ldr" ? 40 : 52} y={it.symbol === "led" || it.symbol === "ldr" ? -24 : -16} fontSize="10.5" fontWeight="600" textAnchor="middle" fill={on ? PICK : INK} stroke="none">
                        {it.title}
                      </text>
                      <text x="52" y="22" fontSize="10" textAnchor="middle" fill={SOFT} stroke="none">
                        {it.value}
                      </text>
                    </g>
                  );
                }
                if (it.kind === "gnd") return <path key={ii} d={`M${it.x} ${r.y}h6v8m-8 0h16m-12 4h8m-5 4h2`} transform={`translate(0 0)`} />;
                if (it.kind === "rail")
                  return (
                    <g key={ii}>
                      <path d={`M${it.x} ${r.y}h6v-8m-6 0h12`} />
                      <text x={it.x + 6} y={r.y - 12} fontSize="10.5" fontWeight="600" textAnchor="middle" fill={INK} stroke="none">
                        {it.label}
                      </text>
                    </g>
                  );
                if (it.kind === "net")
                  return (
                    <text key={ii} x={it.x + 4} y={r.y + 4} fontSize="11" fontWeight="600" fill={INK} stroke="none">
                      {it.label}
                    </text>
                  );
                return <circle key={ii} cx={it.x + 3} cy={r.y} r="3" fill="rgb(var(--surface))" />;
              })}
            </g>
          );
        })}

        {sch.modules.map((m) => {
          const on = picked.has(m.id);
          return (
            <g key={m.id} onClick={onSelect ? (e) => onSelect(m.id, e.shiftKey || e.metaKey) : undefined} style={onSelect ? { cursor: "pointer" } : undefined} stroke={on ? PICK : INK} data-sch-part={m.id}>
              <title>{`${m.title}: ${m.name}`}</title>
              <rect x={m.x} y={m.y} width={m.w} height={m.h} rx="3" fill="rgb(var(--surface))" />
              <text x={m.x + 8} y={m.y + 16} fontSize="10.5" fontWeight="600" fill={on ? PICK : INK} stroke="none">
                {m.title}
                <tspan fontWeight="400" fill={SOFT}>
                  {"  "}
                  {m.name.length > 16 ? `${m.name.slice(0, 15)}…` : m.name}
                </tspan>
              </text>
              {m.pins.map((p) => (
                <g key={p.id}>
                  <path d={`M${m.x - 14} ${p.y}h14`} />
                  <text x={m.x + 6} y={p.y + 4} fontSize="10.5" fill={INK} stroke="none">
                    {p.id}
                  </text>
                  <text x={m.x - 18} y={p.y + 4} fontSize="11" fontWeight="600" textAnchor="end" fill={INK} stroke="none">
                    {p.net}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );

  if (!interactive) return svg;
  return (
    <div ref={boxRef} className={`h-full overflow-auto bg-slate-50 ${className}`} onClick={(e) => e.target === e.currentTarget && onSelect?.(null)} style={{ paddingLeft: insets.left, paddingRight: insets.right, paddingTop: insets.top, paddingBottom: insets.bottom + 44 }} data-view="schematic">
      {empty ? (
        <p className="p-6 text-[13px] text-slate-500">Add a board and some parts, then wire them: the schematic draws itself from the wiring.</p>
      ) : (
        <div className="flex min-h-full w-full">
          <div className="m-auto shrink-0">
            <div className="w-fit overflow-hidden rounded-xl border border-slate-200 bg-surface">{svg}</div>
            <p className="mt-2 max-w-xl text-[11.5px] leading-relaxed text-slate-500" style={{ width: Math.max(240, sch.width * zoom) }}>
              Drawn from your wiring. Labels with the same name are joined. Edit the circuit in the 3D or 2D view.
              {sch.loose.length ? ` Not connected yet: ${sch.loose.map((x) => x.toUpperCase()).join(", ")}.` : ""}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

export default SchematicView;
