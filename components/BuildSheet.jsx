"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { buildSheet } from "../lib/buildSheet";
import CircuitCanvas from "./CircuitCanvas";
import SchematicView from "./SchematicView";
import { LabIcon, btn, btnPrimary } from "./labUi";

const PRINT_CSS = `
@media print {
  body > *:not(#lab-build-sheet) { display: none !important; }
  #lab-build-sheet { position: static !important; overflow: visible !important; background: white !important; }
  #lab-build-sheet .sheet-page { box-shadow: none !important; border: 0 !important; margin: 0 !important; max-width: none !important; }
  #lab-build-sheet .no-print { display: none !important; }
  #lab-build-sheet section { break-inside: avoid; }
  @page { margin: 14mm; }
}`;

const H = ({ children }) => <h3 className="mb-2 mt-6 text-[13px] font-semibold text-slate-900">{children}</h3>;
const th = "border-b border-slate-300 px-2 py-1.5 text-left text-[11.5px] font-medium text-slate-500";
const td = "border-b border-slate-100 px-2 py-1.5 align-top text-[12.5px] text-slate-800";
const noop = () => {};

/**
 * Rendered into <body> (above the editor's own layers) so printing can hide everything else.
 *
 * Printable "Build it for real" sheet for the current bench: parts to buy, where they go, every
 * jumper, the breadboard picture, the schematic, libraries and safety notes.
 */
export default function BuildSheet({ name, board, circuit, netlist, files, guided = null, onClose }) {
  const sheet = useMemo(() => buildSheet({ circuit, netlist, board, files }), [circuit, netlist, board, files]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  let sectionNo = 0;
  const num = () => ++sectionNo;

  const body = (
    <div id="lab-build-sheet" className="fixed inset-0 z-[200] overflow-y-auto bg-[#0d1729]/50 p-4" role="dialog" aria-modal="true" aria-label="Build it for real" data-build-sheet>
      <style>{PRINT_CSS}</style>
      <div className="theme-light sheet-page mx-auto max-w-4xl rounded-xl border border-slate-200 bg-surface p-6 text-slate-900 shadow-lg">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-medium text-slate-500">Build it for real</p>
            <h2 className="text-[18px] font-semibold text-slate-900">{name || "Untitled project"}</h2>
            <p className="mt-0.5 text-[12.5px] text-slate-600">
              {board?.name}
              {guided ? ` · guided project: ${guided.title}` : ""} · {new Date().toLocaleDateString()}
            </p>
          </div>
          <div className="no-print flex shrink-0 gap-1.5">
            <button type="button" onClick={() => window.print()} className={`${btnPrimary} h-8`}>
              <LabIcon name="print" className="h-3.5 w-3.5" />
              Print
            </button>
            <button type="button" onClick={onClose} className={`${btn} h-8`} aria-label="Close">
              Close
            </button>
          </div>
        </div>

        {sheet.toFix.length ? (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50/60 px-3 py-2 text-[12.5px] text-amber-900" data-sheet-tofix>
            <p className="font-medium">Fix these on the bench before you build it:</p>
            <ul className="mt-1 list-disc pl-5">
              {sheet.toFix.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section>
          <H>{num()}. Parts</H>
          <table className="w-full border-collapse" data-sheet-parts>
            <thead>
              <tr>
                <th className={`${th} w-14`}>Qty</th>
                <th className={th}>Part</th>
                <th className={th}>On the bench</th>
              </tr>
            </thead>
            <tbody>
              {sheet.shopping.map((g) => (
                <tr key={g.key}>
                  <td className={`${td} tabular-nums`}>{g.n}</td>
                  <td className={td}>{g.label}</td>
                  <td className={`${td} text-slate-500`}>{g.ids.map((x) => x.toUpperCase()).join(", ")}</td>
                </tr>
              ))}
              <tr>
                <td className={td}>1</td>
                <td className={td}>USB cable for the {board?.name || "board"}</td>
                <td className={td} />
              </tr>
            </tbody>
          </table>
        </section>

        {sheet.placement.length ? (
          <section>
            <H>{num()}. Put the parts on the breadboard</H>
            <table className="w-full border-collapse" data-sheet-placement>
              <thead>
                <tr>
                  <th className={`${th} w-40`}>Part</th>
                  <th className={th}>Legs go in</th>
                </tr>
              </thead>
              <tbody>
                {sheet.placement.map((p) => (
                  <tr key={p.id}>
                    <td className={td}>
                      <span className="font-medium">{p.title}</span> <span className="text-slate-500">{p.name}</span>
                    </td>
                    <td className={td}>{p.onBreadboard ? p.pins.map((x) => `${x.pin} → ${x.at}`).join(" · ") : "Off the breadboard: connect it with jumper wires (see below)."}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1.5 text-[11.5px] text-slate-500">Holes are named by row letter (a–j) and column number, as printed on most breadboards.</p>
          </section>
        ) : null}

        {sheet.wires.length ? (
          <section>
            <H>{num()}. Wires</H>
            <table className="w-full border-collapse" data-sheet-wires>
              <thead>
                <tr>
                  <th className={`${th} w-10`}>#</th>
                  <th className={th}>From</th>
                  <th className={th}>To</th>
                  <th className={`${th} w-24`}>Colour</th>
                </tr>
              </thead>
              <tbody>
                {sheet.wires.map((w, i) => (
                  <tr key={w.id}>
                    <td className={`${td} tabular-nums text-slate-500`}>{i + 1}</td>
                    <td className={td}>{w.from}</td>
                    <td className={td}>{w.to}</td>
                    <td className={`${td} text-slate-500`}>{w.color}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1.5 text-[11.5px] text-slate-500">Wire colours are only a convention (red for +, black for GND); any colour works.</p>
          </section>
        ) : null}

        <section>
          <H>{num()}. Breadboard picture</H>
          <div className="h-[380px] overflow-hidden rounded-md border border-slate-200" data-sheet-picture>
            <CircuitCanvas circuit={circuit} netlist={netlist} selection={{ parts: [], wire: null }} onSelectionChange={noop} onCommit={noop} onAddPart={noop} onNotice={noop} issuesByPart={new Map()} highlightPins={null} onRotate={noop} onDelete={noop} onDuplicate={noop} wirePrefs={{ color: "auto", style: "jumper" }} readOnly />
          </div>
        </section>

        <section>
          <H>{num()}. Schematic</H>
          <div className="overflow-hidden rounded-md border border-slate-200 p-2">
            <SchematicView circuit={circuit} netlist={netlist} interactive={false} />
          </div>
          <p className="mt-1.5 text-[11.5px] text-slate-500">Labels with the same name (D9, 5V, GND…) are connected.</p>
        </section>

        {sheet.libraries.length || files?.some((f) => /\.ino$/i.test(f.name)) ? (
          <section>
            <H>{num()}. Code</H>
            <p className="text-[12.5px] leading-relaxed text-slate-700">
              Open the project&apos;s sketch ({files.filter((f) => /\.(ino|h|cpp)$/i.test(f.name)).map((f) => f.name).join(", ")}) in the Arduino IDE, choose “{board?.name}” as the board, and upload it — or use Upload in WireLab with the board on USB.
            </p>
            {sheet.libraries.length ? (
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-700">
                Install these libraries first (Arduino IDE → Library Manager): <span className="font-medium">{sheet.libraries.map((l) => l.replace(/\.h$/, "")).join(", ")}</span>.
              </p>
            ) : null}
          </section>
        ) : null}

        <section>
          <H>{num()}. Power and safety</H>
          <ul className="list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-slate-700" data-sheet-notes>
            {sheet.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
            Made from your Lab project. The Lab&apos;s checks catch common wiring mistakes, but they can&apos;t prove a circuit is safe, and on-screen behaviour is emulated — real parts can differ.
          </p>
        </section>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
