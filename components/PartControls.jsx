"use client";

/**
 * Controls for the Wave 1 input parts that aren't plain sliders: touch / tilt / magnet toggles, a
 * 4×4 keypad (hold a key), a joystick (two sliders and a press), a rotary encoder (turn and press)
 * and a remote control. Specs and value shapes live in lib/parts/controls.js.
 */
import { KEYPAD_KEYS, PART_CONTROLS, REMOTE_KEYS, partControlValue } from "../lib/parts/controls";
import { btn, btnPrimary } from "./labUi";

const pct = (x) => `${Math.round(x * 100)}%`;

/** Press-and-hold button: down → on, up / leave → off (keyboard: Space / Enter). */
function HoldKey({ label, active, onDown, onUp, className = "", ...rest }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          onDown();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") onUp();
      }}
      onBlur={() => active && onUp()}
      className={`${active ? "border-slate-900 bg-slate-900 text-surface" : "border-slate-200 bg-surface text-slate-700 hover:border-slate-400"} rounded-md border text-[12px] font-medium ${className}`}
      {...rest}
    >
      {label}
    </button>
  );
}

export function hasPartControl(type) {
  return Boolean(PART_CONTROLS[type]);
}

export default function PartControl({ comp, def, value: raw, onChange, name }) {
  const spec = PART_CONTROLS[def.type];
  const value = partControlValue(def.type, raw);
  switch (spec.kind) {
    case "toggle":
      return (
        <button type="button" aria-pressed={value} onClick={() => onChange(!value)} className={`${value ? btnPrimary : btn} h-7 w-full justify-between`} data-part-control={comp.id}>
          <span>{name}</span>
          <span className="text-[11.5px]">{value ? spec.on : spec.off}</span>
        </button>
      );
    case "keypad":
      return (
        <div data-part-control={comp.id}>
          <span className="flex justify-between text-[12px] text-slate-700">
            <span>{name}</span>
            <span className="text-slate-500">{value ? `holding ${value}` : "hold a key"}</span>
          </span>
          <div className="mt-1.5 grid grid-cols-4 gap-1" role="group" aria-label={`${name} keys`}>
            {KEYPAD_KEYS.flat().map((k) => (
              <HoldKey key={k} label={k} active={value === k} onDown={() => onChange(k)} onUp={() => onChange("")} className="h-7" data-keypad-key={k} aria-label={`Key ${k}`} />
            ))}
          </div>
        </div>
      );
    case "joystick":
      return (
        <div className="space-y-1.5" data-part-control={comp.id}>
          <span className="block text-[12px] font-medium text-slate-700">{name}</span>
          {[
            ["x", "Left ↔ right"],
            ["y", "Down ↕ up"]
          ].map(([k, label]) => (
            <label key={k} className="block text-[12px]">
              <span className="flex justify-between text-slate-600">
                <span>{label}</span>
                <span className="text-slate-500">{pct(value[k])}</span>
              </span>
              <input type="range" min={0} max={1} step={0.01} value={value[k]} onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) })} className="mt-1 w-full" aria-label={`${name} ${label}`} />
            </label>
          ))}
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onChange({ ...value, x: 0.5, y: 0.5 })} className={`${btn} h-7 flex-1 justify-center`}>
              Centre
            </button>
            <HoldKey label={value.pressed ? "Pressed" : "Press stick"} active={value.pressed} onDown={() => onChange({ ...value, pressed: true })} onUp={() => onChange({ ...value, pressed: false })} className="h-7 flex-1" />
          </div>
        </div>
      );
    case "encoder":
      return (
        <div className="space-y-1.5" data-part-control={comp.id}>
          <span className="flex justify-between text-[12px] text-slate-700">
            <span>{name}</span>
            <span className="tabular-nums text-slate-500">{value.position} clicks</span>
          </span>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onChange({ ...value, position: value.position - 1 })} className={`${btn} h-7 flex-1 justify-center`} data-encoder-turn="left">
              ↺ Turn left
            </button>
            <button type="button" onClick={() => onChange({ ...value, position: value.position + 1 })} className={`${btn} h-7 flex-1 justify-center`} data-encoder-turn="right">
              Turn right ↻
            </button>
          </div>
          <HoldKey label={value.pressed ? "Pressed" : "Press the knob"} active={value.pressed} onDown={() => onChange({ ...value, pressed: true })} onUp={() => onChange({ ...value, pressed: false })} className="h-7 w-full" />
        </div>
      );
    case "remote":
      return (
        <div data-part-control={comp.id}>
          <span className="flex justify-between text-[12px] text-slate-700">
            <span>{name}</span>
            <span className="text-slate-500">{value.code === null ? "press a button" : `sent 0x${value.code.toString(16).toUpperCase().padStart(2, "0")}`}</span>
          </span>
          <div className="mt-1.5 grid grid-cols-3 gap-1" role="group" aria-label={`${name} remote`}>
            {REMOTE_KEYS.map(([label, code]) => (
              <button
                key={label}
                type="button"
                onClick={() => onChange({ code, seq: value.seq + 1 })}
                className={`${btn} h-7 justify-center ${label === "▲" || label === "▼" ? "col-start-2" : label === "◀" ? "col-start-1" : ""}`}
                data-remote-key={label}
                title={`NEC command 0x${code.toString(16).toUpperCase().padStart(2, "0")}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      );
    default:
      return null;
  }
}
