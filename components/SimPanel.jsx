"use client";

/**
 * Run panel: what the running sketch (or the circuit check) is doing — status, inputs, readings.
 * Every voltage and current comes from lib/dc.js and is labelled as an estimate; it's never
 * presented as a measurement. The student's level picks the wording and how many numbers show.
 */

import { useState } from "react";
import { AskButton, IssueHelp } from "./IssueHelp";
import { askAboutCompile } from "../lib/assistantAsk";
import { boardForComponentType, codePinName } from "../lib/boards";
import { getComponentDef } from "../lib/components";
import { DC_DISCLAIMER, PIN_MODES, defaultControl, effectiveMode, formatAmps, formatVolts, PIN_ELECTRICS } from "../lib/dc";
import { RUN_DISCLAIMER, waveLabel } from "../lib/avr/link";
import { SENSOR_CONTROLS, sensorValueText, sensorValues } from "../lib/sensorControls";
import PartControl, { hasPartControl } from "./PartControls";
import { partName } from "../lib/names";
import { LabIcon, btn, btnPrimary } from "./labUi";

const MODE_LABEL = { input: "Input", pullup: "Input pull-up", pulldown: "Input pull-down", high: "HIGH", low: "LOW" };
const SEV = {
  error: "border-rose-200 bg-rose-50",
  warning: "border-amber-200 bg-amber-50",
  info: "border-slate-200 bg-surface"
};
const ERRORS = {
  "too-big": "This circuit is too large to estimate in the browser (over 300 joined points in one circuit).",
  "no-convergence": "The estimate didn't settle for part of this circuit, so some readings are missing. Check for parts wired in an unusual way.",
  unsettled: "A relay or regulator kept switching between states, so the readings may be unreliable."
};

const pct = (b) => `${Math.round(b * 100)}%`;
const formatClock = (ms) => {
  const s = Math.floor((ms || 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const supplyText = (r) => (r.supply === undefined ? null : r.supply === null ? "not powered" : `supply ${formatVolts(r.supply)}${r.powered ? "" : " · not powered"}${r.note ? ` · ${r.note}` : ""}`);
const lcdLine = (row) => row.map((c) => (c < 16 ? "▪" : c === 0xdf ? "°" : c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : "?")).join("").trimEnd();

/** What a module shows while the sketch runs (null when the sketch hasn't drawn on it). */
function screenText(r) {
  const sc = r.screen;
  if (!sc) return null;
  if (sc.kind === "lcd") {
    if (!sc.on) return "display off — the sketch hasn't switched it on";
    const lines = sc.rows.map(lcdLine).filter(Boolean);
    return `${lines.length ? lines.map((l) => `“${l}”`).join(" / ") : "blank"}${sc.backlight ? "" : " · backlight off"}`;
  }
  if (sc.kind === "oled") {
    if (!sc.on) return "display off — the sketch hasn't switched it on";
    const lit = sc.px.reduce((a, b) => a + b, 0);
    return lit ? `showing the sketch's picture (${Math.max(1, Math.round((lit / sc.px.length) * 100))}% of pixels lit)` : "on, nothing drawn";
  }
  if (sc.kind === "strip") {
    const lit = sc.colors.filter((c) => c[0] | c[1] | c[2]).length;
    return `${lit} of ${sc.colors.length} LEDs lit`;
  }
  if (sc.kind === "digits") {
    if (!sc.on) return "display off — the sketch hasn't switched it on";
    const text = digitsText(sc.segs);
    return text.trim() ? `showing “${text}” · brightness ${sc.brightness} of 7` : "on, nothing shown";
  }
  if (sc.kind === "matrix") {
    if (!sc.on) return "display off (shut down) — the sketch hasn't woken it";
    if (sc.test) return "test mode: every LED on";
    const lit = sc.rows.reduce((a, r) => a + [...Array(8)].filter((_, k) => r & (1 << k)).length, 0);
    return lit ? `${lit} of 64 LEDs lit · brightness ${sc.intensity} of 15` : "on, nothing lit";
  }
  if (sc.kind === "stepper") {
    const turns = Math.abs(sc.turns);
    return `${sc.halfSteps >= 0 ? "turned" : "turned back"} ${turns >= 1 ? `${turns.toFixed(2)} turns` : `${Math.round(turns * 360)}°`} (${Math.abs(sc.halfSteps)} half-steps) · shaft at ${sc.angle}°`;
  }
  return null;
}

/** 7-segment patterns → the characters they look like ("12:34"). */
const SEG_CHARS = { 0x3f: "0", 0x06: "1", 0x5b: "2", 0x4f: "3", 0x66: "4", 0x6d: "5", 0x7d: "6", 0x07: "7", 0x7f: "8", 0x6f: "9", 0x77: "A", 0x7c: "b", 0x39: "C", 0x5e: "d", 0x79: "E", 0x71: "F", 0x40: "-", 0x00: " ", 0x76: "H", 0x38: "L", 0x73: "P", 0x3e: "U", 0x54: "n", 0x5c: "o", 0x50: "r", 0x78: "t" };
export function digitsText(segs) {
  return segs.map((s, i) => `${SEG_CHARS[s & 0x7f] ?? "?"}${i === 1 && s & 0x80 ? ":" : ""}`).join("");
}

/** One line describing what a part is doing. */
export function readingText(r) {
  if (!r) return null;
  if (r.screen) {
    const t = screenText(r);
    if (t) return t;
  }
  if (r.text && typeof r.pwm === "number") return `${r.text} · PWM ${pct(r.pwm)}`;
  if (r.text) return r.text;
  switch (r.type) {
    case "led":
      if (typeof r.pwm === "number") return r.brightness > 0 ? `PWM ${pct(r.pwm)} · ${formatAmps(r.current)} average · lit ${pct(r.brightness)}` : `PWM ${pct(r.pwm)} · too dim to see`;
      return r.brightness > 0 ? `${formatAmps(r.current)} · lit ${pct(r.brightness)}` : "off";
    case "rgb-led": {
      const on = Object.entries(r.channels).filter(([, c]) => c.brightness > 0);
      return on.length ? on.map(([ch, c]) => `${ch} ${typeof c.pwm === "number" ? `PWM ${pct(c.pwm)}` : formatAmps(c.current)}`).join(" · ") : "off";
    }
    case "buzzer":
      if (r.tone) return `tone ${r.tone} Hz${r.kind === "active" ? " (an active buzzer beeps at its own pitch)" : ""}`;
      return r.kind === "passive" ? `${formatAmps(r.current)} · silent on a steady level (needs tone())` : r.sounding ? `${formatAmps(r.current)} · beeping` : "silent";
    case "servo":
      if (typeof r.angle === "number") return `${r.angle}° (pulse ${Math.round(r.pulseUs)} µs)${r.powered === false ? " · not powered" : ""}`;
      if (r.pulseUs) return `pulse ${Math.round(r.pulseUs)} µs — not a servo signal`;
      return r.supply === undefined ? null : r.supply === null ? "not powered" : `supply ${formatVolts(r.supply)}${r.powered ? " · no signal" : " · not powered"}`;
    case "dc-motor":
      return r.speed ? `${formatVolts(Math.abs(r.volts))} · ${formatAmps(r.current)} · ${r.speed > 0 ? "turning" : "turning backwards"} ${pct(Math.min(1, Math.abs(r.speed)))}` : "stopped";
    case "relay":
      return `${r.on ? "on (COM–NO closed)" : "off (COM–NC closed)"}${r.coil !== null && r.coil !== undefined ? ` · coil ${formatVolts(r.coil)}` : ""}`;
    case "npn-transistor":
      return r.state === "off" ? "off" : `${r.state} · Ic ${formatAmps(r.ic)} · Ib ${formatAmps(r.ib)}`;
    case "resistor":
      return Math.abs(r.current) < 1e-6 ? "no current" : `${formatAmps(r.current)} · ${formatVolts(Math.abs(r.volts))} · ${(r.power * 1000).toFixed(r.power < 0.01 ? 2 : 0)} mW`;
    case "ldr":
      return `${Math.round(r.ohms) >= 1000 ? `${(r.ohms / 1000).toFixed(1)} kΩ` : `${Math.round(r.ohms)} Ω`} at this light`;
    case "potentiometer":
      return r.wiper !== null ? `wiper ${formatVolts(r.wiper)}` : null;
    case "diode":
      return Math.abs(r.current) < 1e-6 ? "not conducting" : `${formatAmps(r.current)}`;
    case "usb-power":
    case "battery":
      return `${formatVolts(r.volts ?? 0)} · supplying ${formatAmps(r.current)}`;
    case "breadboard-psu":
      return `A ${formatAmps(r.currentA)} · B ${formatAmps(r.currentB)}`;
    case "regulator-3v3":
      return r.vin === null ? null : `in ${formatVolts(r.vin)} → out ${formatVolts(r.vout ?? 0)} · ${formatAmps(r.current)}`;
    case "capacitor":
    case "capacitor-electrolytic":
      return r.volts !== null ? `${formatVolts(Math.abs(r.volts))} across it (charged)` : null;
    default:
      return supplyText(r);
  }
}

/** One part for the assistant: what it is doing, and what the user has set it to. */
export function liveText(comp, reading, control) {
  const bits = [readingText(reading)];
  const value = control ?? defaultControl(comp.type);
  if (SENSOR_CONTROLS[comp.type]) {
    const set = sensorValues(comp.type, control);
    bits.push(`the user set it to ${SENSOR_CONTROLS[comp.type].map((c) => `${c.label.toLowerCase()} ${sensorValueText(comp.type, c.key, set[c.key], c.unit)}`).join(", ")}`);
  } else if (comp.type === "push-button") bits.push(value ? "pressed" : "not pressed");
  else if (typeof value === "boolean") bits.push(value ? "active" : "not active");
  else if (typeof value === "number") bits.push(comp.type === "lm35" ? `the user set it to ${value} °C` : `the user set it to ${pct(value)}`);
  return bits.filter(Boolean).join("; ");
}

/** Plain-words reading for the Beginner level (falls back to the normal one for parts without numbers). */
export function simpleReadingText(r) {
  if (!r) return null;
  if (r.screen) {
    const t = screenText(r);
    if (t) return t;
  }
  if (r.simple) return r.simple;
  switch (r.type) {
    case "led":
      return r.brightness > 0 ? (r.brightness < 0.25 ? "on, dim" : "on") : "off — no current flows through it";
    case "rgb-led": {
      const on = Object.entries(r.channels).filter(([, c]) => c.brightness > 0).map(([ch]) => ch);
      return on.length ? `on: ${on.join(" + ")}` : "off";
    }
    case "buzzer":
      if (r.tone) return "playing a tone";
      return r.kind === "passive" ? "silent (a passive buzzer needs tone())" : r.sounding ? "beeping" : "silent";
    case "servo":
      if (typeof r.angle === "number") return `turned to ${r.angle}°${r.powered === false ? " · not powered" : ""}`;
      return r.supply === null || r.powered === false ? "not powered" : "waiting for a signal";
    case "dc-motor":
      return r.speed ? (r.speed > 0 ? "turning" : "turning backwards") : "stopped";
    case "relay":
      return r.on ? "switched on" : "switched off";
    case "npn-transistor":
      return r.state === "off" ? "off" : "on — letting current through";
    case "resistor":
      return Math.abs(r.current) < 1e-6 ? "no current" : "current flows";
    case "diode":
      return Math.abs(r.current) < 1e-6 ? "not conducting" : "conducting";
    case "potentiometer":
    case "ldr":
    case "capacitor":
    case "capacitor-electrolytic":
      return null;
    case "usb-power":
    case "battery":
    case "breadboard-psu":
    case "regulator-3v3":
      return "supplying power";
    default:
      return r.supply === undefined ? null : r.supply === null || !r.powered ? "not powered" : "powered";
  }
}

/** A one-line note with an ⓘ that opens the full explanation. */
export function InfoLine({ text, detail, className = "" }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`text-[11.5px] leading-relaxed text-slate-500 ${className}`} data-info-line>
      <span>{text}</span>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Hide details" : "More about this"} title={open ? "Hide details" : "More about this"} className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 align-[-2px] text-[10px] font-semibold text-slate-500 hover:border-slate-500 hover:text-slate-800">
        i
      </button>
      {open ? <p className="mt-1 text-slate-600">{detail}</p> : null}
    </div>
  );
}

/** Sliders for a sensor the sketch reads over a data protocol (DHT22, BMP280, HC-SR04). */
function SensorControl({ comp, def, value, onChange, name: shownName }) {
  const name = shownName || comp.label || comp.id;
  return (
    <div className="space-y-1.5" data-sensor-control={comp.id}>
      <span className="block text-[12px] font-medium text-slate-700">{name}</span>
      {SENSOR_CONTROLS[def.type].map((c) => (
        <label key={c.key} className="block text-[12px]">
          <span className="flex justify-between text-slate-600">
            <span>{c.label}</span>
            <span className="text-slate-500">
              {sensorValueText(def.type, c.key, value[c.key], c.unit)}
            </span>
          </span>
          <input
            type="range"
            min={c.min}
            max={c.max}
            step={c.step}
            value={value[c.key]}
            onChange={(e) => onChange({ ...value, [c.key]: Number(e.target.value) })}
            className="mt-1 w-full"
            aria-label={`${name} ${c.label.toLowerCase()}`}
          />
        </label>
      ))}
    </div>
  );
}

function Section({ title, children, aside }) {
  return (
    <section className="border-b border-slate-100 px-3 py-3">
      {title ? (
        <h3 className="mb-2 flex items-center justify-between text-[12px] font-semibold text-slate-600">
          {title}
          {aside}
        </h3>
      ) : null}
      {children}
    </section>
  );
}

export function Control({ comp, def, value, onChange, name: shownName }) {
  const name = shownName || comp.label || comp.id;
  if (SENSOR_CONTROLS[def.type]) return <SensorControl comp={comp} def={def} name={name} value={sensorValues(def.type, value)} onChange={onChange} />;
  if (hasPartControl(def.type)) return <PartControl comp={comp} def={def} name={name} value={value} onChange={onChange} />;
  switch (def.type) {
    case "push-button":
      return (
        <button
          type="button"
          aria-pressed={Boolean(value)}
          onClick={() => onChange(!value)}
          className={`${value ? btnPrimary : btn} h-7 w-full justify-between`}
        >
          <span>{name}</span>
          <span className="text-[11.5px]">{value ? "Pressed" : "Press"}</span>
        </button>
      );
    case "slide-switch":
      return (
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-slate-700">{name}</span>
          <span className="flex overflow-hidden rounded-md border border-slate-200">
            {["1", "2"].map((p) => (
              <button key={p} type="button" aria-pressed={value === p} onClick={() => onChange(p)} className={`h-6 px-2 ${value === p ? "bg-slate-900 text-surface" : "bg-surface text-slate-600"}`}>
                Common–{p}
              </button>
            ))}
          </span>
        </div>
      );
    case "pir":
    case "ir-sensor": {
      const word = def.type === "pir" ? ["Motion", "No motion"] : ["Obstacle", "Clear"];
      return (
        <button type="button" aria-pressed={Boolean(value)} onClick={() => onChange(!value)} className={`${value ? btnPrimary : btn} h-7 w-full justify-between`}>
          <span>{name}</span>
          <span className="text-[11.5px]">{value ? word[0] : word[1]}</span>
        </button>
      );
    }
    default: {
      const temp = def.type === "lm35";
      const min = temp ? 0 : 0;
      const max = temp ? 100 : 1;
      const step = temp ? 1 : 0.01;
      const shown = temp ? `${value} °C` : def.type === "ldr" ? `light ${pct(value)}` : `${pct(value)}`;
      // potentiometer, slide-pot: position along the track
      return (
        <label className="block text-[12px]">
          <span className="flex justify-between text-slate-700">
            <span>{name}</span>
            <span className="text-slate-500">{shown}</span>
          </span>
          <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full" aria-label={`${name} ${temp ? "temperature" : def.type === "ldr" ? "light" : "position"}`} />
        </label>
      );
    }
  }
}

/**
 * @param {{
 *   on: boolean; dc: any; sim: { pins: Record<string, string>; parts: Record<string, any> };
 *   circuit: any; netlist: any; fromCode: boolean;
 *   run?: { status: string; boardInst: string | null; waves: Record<string, any>; speed: number; timeMs: number } | null;
 *   level?: string; start?: { canRun: boolean; why: string | null; boardName: string; onRun: () => void } | null;
 *   onStart: () => void; onStop: () => void; onPinMode: (ref: string, mode: string) => void;
 *   onControl: (id: string, value: any) => void; onResetFromCode: () => void; onFocusIssue: (i: any) => void;
 * }} props
 */
export default function SimPanel({ on, dc, sim, circuit, netlist, fromCode, run = null, devices = null, codeIssues = [], level = "intermediate", start = null, onShowCode, onFixCode, onStart, onStop, onPinMode, onControl, onResetFromCode, onFocusIssue, onConcept = null, onAsk = null }) {
  const running = run?.status === "running";
  const beginner = level === "beginner";
  const advanced = level === "advanced";
  const nameOf = (comp) => partName(circuit, comp, { withId: advanced });
  if (!on) {
    return (
      <div className="border-b border-slate-100 p-3" data-run-intro>
        <p className="text-[13px] leading-relaxed text-slate-700">
          {start?.canRun
            ? `Start runs your sketch on a virtual ${start.boardName}: LEDs light, buttons and sensors work, Serial prints.`
            : "Start checks the circuit: which LEDs light, what each pin reads, and what draws too much current."}
        </p>
        {!start?.canRun && start?.why ? <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">{start.why}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {start?.canRun ? (
            <>
              <button type="button" onClick={start.onRun} className={`${btnPrimary} h-8`} data-run-start="run">
                <LabIcon name="play" className="h-3.5 w-3.5" />
                Start
              </button>
              <button type="button" onClick={onStart} className={`${btn} h-8`} disabled={!circuit.components.length} data-run-start="check" title="Estimate the voltages without running the code">
                Check circuit only
              </button>
            </>
          ) : (
            <button type="button" onClick={onStart} className={`${btnPrimary} h-8`} disabled={!circuit.components.length} data-run-start="check">
              <LabIcon name="play" className="h-3.5 w-3.5" />
              Start
            </button>
          )}
        </div>
      </div>
    );
  }

  const boards = circuit.components
    .map((c) => ({ comp: c, def: getComponentDef(c.type), profile: boardForComponentType(c.type) }))
    .filter((b) => b.def && b.profile);
  const controls = circuit.components.map((c) => ({ comp: c, def: getComponentDef(c.type) })).filter((x) => x.def && (defaultControl(x.def.type) !== undefined || SENSOR_CONTROLS[x.def.type]));
  const deviceNote = new Map((devices?.notes || []).map((n) => [n.id, n.text]));
  const deviceOn = new Map((devices?.devices || []).map((d) => [d.id, d]));
  const sensorText = (id) => {
    const d = deviceOn.get(id);
    if (!d?.values) return null;
    const v = d.values;
    if (d.kind === "dht22") return `answers the sketch: ${v.tempC.toFixed(1)} °C, ${Math.round(v.humidity)} % humidity`;
    if (d.kind === "bmp280") return `answers the sketch at 0x${d.addr.toString(16)}: ${v.tempC.toFixed(1)} °C, ${v.pressureHpa} hPa`;
    if (d.kind === "hcsr04") return v.distanceCm >= 2 && v.distanceCm <= 400 ? `echoes ${v.distanceCm} cm` : "nothing in range (echo times out)";
    return null;
  };
  const readings = circuit.components
    .map((c) => ({ comp: c, def: getComponentDef(c.type), text: (running && deviceNote.get(c.id)) || (running && sensorText(c.id)) || (beginner ? simpleReadingText : readingText)(dc?.parts[c.id]), warn: running && deviceNote.has(c.id) }))
    .filter((x) => x.def && x.text && !x.def.board && x.def.type !== "push-button" && x.def.type !== "slide-switch");

  return (
    <div>
      <Section>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900" data-run-state={running ? "running" : "estimate"}>
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            {running ? "Running your sketch" : "Checking the circuit"}
          </span>
          <button type="button" onClick={onStop} className={`${btn} h-7`}>
            Stop
          </button>
        </div>
        {running ? (
          <p className="mt-1.5 text-[11.5px] text-slate-500" data-run-clock>
            Board time {formatClock(run.timeMs)}
            {run.speed < 0.8 ? ` · running at about ${Math.round(run.speed * 100)}% speed on this computer` : ""}
          </p>
        ) : null}
        <InfoLine className="mt-1.5" text={running ? "Chip emulated · voltages estimated, not measured" : "Voltages and currents estimated, not measured"} detail={running ? RUN_DISCLAIMER : DC_DISCLAIMER} />
        {dc?.error ? <p className="mt-2 rounded-md bg-amber-50 px-2.5 py-2 text-[12px] text-amber-900">{ERRORS[dc.error] || "Part of the estimate failed."}</p> : null}
      </Section>

      {codeIssues.length ? (
        <Section title="Sketch and wiring">
          <ul className="space-y-1.5" aria-label="Sketch and wiring">
            {codeIssues.map((i) => (
              <li key={i.id} className={`rounded-md border px-2.5 py-2 ${SEV[i.severity] || SEV.info}`} data-sim-code-issue={i.code}>
                <p className="text-[12.5px] font-medium text-slate-900">{i.title}</p>
                {i.detail ? <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">{i.detail}</p> : null}
                {i.at || i.fix ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {i.fix && onFixCode ? (
                      <button type="button" onClick={() => onFixCode(i)} className={`${btnPrimary} h-6 px-2 text-[11.5px]`}>
                        {i.fix.label}
                      </button>
                    ) : null}
                    {i.at && onShowCode ? (
                      <button type="button" onClick={() => onShowCode(i.at)} className="text-[11.5px] text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline">
                        Show in code
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {running ? <p className="mt-1.5 text-[11px] text-slate-400">Code changes take effect when you press Start again.</p> : null}
        </Section>
      ) : null}

      {dc?.issues.length ? (
        <Section title={`Problems (${dc.issues.length})`}>
          <ul className="space-y-1.5">
            {dc.issues.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => onFocusIssue(i)} className={`w-full rounded-md border px-2.5 py-2 text-left hover:border-slate-400 ${SEV[i.severity]}`}>
                  <p className="text-[12.5px] font-medium text-slate-900">{i.title}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">{i.detail}</p>
                </button>
                <IssueHelp issue={i} onConcept={onConcept} onAsk={onAsk} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {boards.map(({ comp, def, profile }) => {
        const el = PIN_ELECTRICS[profile.family];
        const board = { profile, el };
        const driven = running && run.boardInst === comp.id;
        const rows = def.pins.filter((p) => {
          if (p.role !== "gpio" || profile.pins[p.id]?.alias) return false;
          const ref = `${comp.id}.${p.id}`;
          const root = netlist.netOf(ref);
          const wired = root && netlist.partPins(root).some((r) => !r.startsWith(`${comp.id}.`));
          // While a sketch runs every pin has a mode; list the wired ones and the ones it drives.
          if (driven) return wired || ["high", "low"].includes(sim.pins[ref]);
          return wired || sim.pins[ref];
        });
        return (
          <Section
            key={comp.id}
            title={`${nameOf(comp)} pins`}
            aside={
              driven ? null : (
                <button type="button" onClick={onResetFromCode} className="text-[11.5px] font-normal text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline" title="Set every pin from the sketch's pinMode / digitalWrite again">
                  Reset from code
                </button>
              )
            }
          >
            {!rows.length ? (
              <p className="text-[12px] text-slate-500">No pins are wired to anything yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {rows.map((p) => {
                  const ref = `${comp.id}.${p.id}`;
                  const mode = effectiveMode(board, p.id, sim.pins[ref]);
                  const r = dc?.pins[ref];
                  const meta = profile.pins[p.id];
                  const modes = PIN_MODES.filter((m) => effectiveMode(board, p.id, m) === m);
                  const wave = driven ? run.waves?.[ref] : null;
                  let reading = "—";
                  if (wave) reading = waveLabel(wave);
                  else if (r && beginner) {
                    if (mode === "high" || mode === "low") reading = `outputs ${mode.toUpperCase()}`;
                    else if (r.logic === "floating") reading = "not connected (floating)";
                    else reading = r.analog !== null ? `reads ${r.logic} · analogRead ≈ ${r.analog}` : `reads ${r.logic}`;
                  } else if (r) {
                    if (mode === "high" || mode === "low") reading = `${formatVolts(r.volts ?? 0)} · ${r.current >= 0 ? "out" : "in"} ${formatAmps(r.current)}`;
                    else if (r.logic === "floating") reading = "floating";
                    else reading = `${formatVolts(r.volts ?? 0)} · ${r.logic}${r.analog !== null ? ` · analogRead ≈ ${r.analog}` : ""}`;
                  }
                  return (
                    <li key={p.id} className="flex items-center gap-2 py-1.5 text-[12px]" data-sim-pin={ref}>
                      <span className="w-12 shrink-0 font-medium text-slate-800" title={`In code: ${codePinName(profile, p.id)}`}>
                        {p.id}
                      </span>
                      {driven ? (
                        <span className="w-[7.5rem] shrink-0 rounded border border-slate-100 bg-slate-50 px-1.5 py-0.5 text-[11.5px] text-slate-700" data-sim-mode={wave ? "wave" : mode} title="Set by your running sketch">
                          {wave ? "Output (wave)" : MODE_LABEL[mode]}
                        </span>
                      ) : (
                        <select
                          value={mode}
                          onChange={(e) => onPinMode(ref, e.target.value)}
                          className="h-6 w-[7.5rem] shrink-0 rounded border border-slate-200 bg-surface px-1 text-[11.5px] text-slate-700"
                          aria-label={`${p.id} mode`}
                          title={meta?.inputOnly ? "Input-only pin" : undefined}
                        >
                          {modes.map((m) => (
                            <option key={m} value={m}>
                              {MODE_LABEL[m]}
                            </option>
                          ))}
                        </select>
                      )}
                      <span className={`min-w-0 flex-1 truncate text-right ${r?.logic === "floating" ? "text-amber-700" : "text-slate-600"}`} data-sim-reading>
                        {reading}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-1.5 text-[11px] text-slate-400">
              {driven ? "Pins are driven by your running sketch." : fromCode ? "Started from your sketch's pinMode / digitalWrite." : "No pin settings found in the sketch — set them here."}
              {advanced ? ` Model: ${el.rOut} Ω output, ${Math.round(el.pullup / 1000)} kΩ pull-up.` : ""}
            </p>
          </Section>
        );
      })}

      {controls.length ? (
        <Section title="Inputs">
          <div className="space-y-2">
            {controls.map(({ comp, def }) => (
              <Control key={comp.id} comp={comp} def={def} name={nameOf(comp)} value={sim.parts[comp.id] ?? defaultControl(def.type)} onChange={(v) => onControl(comp.id, v)} />
            ))}
          </div>
        </Section>
      ) : null}

      {readings.length ? (
        <Section title={beginner ? "What the parts are doing" : "Parts (estimated)"}>
          <ul className="space-y-1">
            {readings.map(({ comp, def, text, warn }) => (
              <li key={comp.id} className="flex gap-2 text-[12px]" data-sim-part={comp.id}>
                <span className="w-28 shrink-0 truncate font-medium text-slate-800" title={`${def.name}${advanced ? "" : ` · ${comp.id}`}`}>
                  {nameOf(comp)}
                </span>
                <span className={`min-w-0 flex-1 ${warn ? "text-amber-700" : "text-slate-600"}`}>{text}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}

/**
 * Compiler errors under the code editor after a failed Run. "Show" jumps to the line.
 * @param {{ run: { errors: any[]; warnings: any[]; log: string }; onShow: (at: { file: string; line: number }) => void; onClose: () => void }} props
 */
export function CompileProblems({ run, onShow, onClose, onAsk }) {
  const list = [...(run.errors || []), ...(run.warnings || [])];
  return (
    <div className="flex max-h-[45%] min-h-[64px] shrink-0 flex-col border-t border-rose-200 bg-surface" role="region" aria-label="Compile errors">
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 py-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />
        <span className="text-[12.5px] font-semibold text-slate-900">
          Didn&apos;t compile — {run.errors.length} error{run.errors.length === 1 ? "" : "s"}
        </span>
        <span className="hidden text-[11.5px] text-slate-500 sm:inline">Fix the code, then press Start again.</span>
        <AskButton onClick={() => onAsk(askAboutCompile().text)} className="ml-auto" />
        <button type="button" onClick={onClose} className="text-[12px] text-slate-500 hover:text-slate-900">
          Close
        </button>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
        {list.map((e, i) => (
          <li key={i} className="flex items-start gap-2 px-3 py-1.5 text-[12px]" data-compile-error={e.severity}>
            <span className={`mt-0.5 shrink-0 rounded px-1 text-[10.5px] font-semibold uppercase ${e.severity === "warning" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700"}`}>{e.severity === "warning" ? "warn" : "error"}</span>
            <span className="min-w-0 flex-1">
              <span className="font-mono text-slate-500">
                {e.file}
                {e.line ? `:${e.line}` : ""}
              </span>{" "}
              <span className="text-slate-800">{e.message}</span>
            </span>
            {e.inSketch && e.line ? (
              <button type="button" onClick={() => onShow({ file: e.file, line: e.line })} className="shrink-0 text-[12px] font-medium text-slate-700 underline-offset-2 hover:text-slate-900 hover:underline">
                Show
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
