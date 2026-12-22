"use client";

import { useMemo, useState } from "react";
import { LAB_BOARDS } from "../lib/boards";
import { COMPONENT_CATEGORIES, listComponentsByCategory } from "../lib/components";
import { PartPicture, ROLE_LABEL, useLabThumbs } from "./LabPanels";
import { LabSubnav } from "./LabProjectsExperience";
import { LabIcon, hasWebGL, input } from "./labUi";

/** Reference for every part in the Lab: pins, supply, notes and what's supported. */
export default function LabComponentsExperience() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [open, setOpen] = useState(null);
  const [webgl] = useState(hasWebGL);
  const thumbs = useLabThumbs(webgl);
  const cats = useMemo(() => listComponentsByCategory(), []);
  const query = q.trim().toLowerCase();

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-50">
      <LabSubnav />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <LabIcon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts" className={`${input} pl-8`} aria-label="Search parts" />
          </div>
          <div className="flex flex-wrap gap-1">
            {[{ id: "all", label: "All" }, ...COMPONENT_CATEGORIES].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                aria-pressed={cat === c.id}
                className={`rounded-full px-3 py-1 text-[12.5px] ${cat === c.id ? "bg-slate-900 font-medium text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-slate-300"}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <p className="mb-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-600">
          Every part can be placed, wired and checked for common wiring mistakes. When you press Start, sensors, displays and other modules answer your sketch, and voltages and currents are estimated.
        </p>

        {cats
          .filter((c) => cat === "all" || c.id === cat)
          .map((c) => {
            const items = c.items.filter((d) => !query || `${d.name} ${d.description} ${d.type}`.toLowerCase().includes(query));
            if (!items.length) return null;
            return (
              <section key={c.id} className="mb-6">
                <h2 className="mb-2 text-[13px] font-semibold text-slate-700">{c.label}</h2>
                <div className="grid items-start gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((d) => {
                    const expanded = open === d.type;
                    const pins = d.breadboard ? [] : d.pins;
                    return (
                      <div key={d.type} className="rounded-xl border border-slate-200 bg-white">
                        <button type="button" onClick={() => setOpen(expanded ? null : d.type)} aria-expanded={expanded} className="flex w-full items-start gap-3 p-3 text-left">
                          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-slate-50">
                            <PartPicture def={d} thumbs={thumbs} size={52} />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[13.5px] font-semibold text-slate-900">{d.name}</span>
                            <span className="mt-0.5 block text-[12.5px] leading-relaxed text-slate-600">{d.description}</span>
                            <span className="mt-1 block text-[11.5px] text-slate-400">
                              {d.breadboard ? `${d.pins.length} holes` : `${pins.length} pins`}
                              {d.power ? ` · ${d.power.min}–${d.power.max} V supply` : ""}
                            </span>
                          </span>
                        </button>
                        {expanded ? (
                          <div className="border-t border-slate-100 px-3 py-3 text-[12.5px]">
                            <p className="leading-relaxed text-slate-700">{d.docs?.summary}</p>
                            {d.docs?.notes?.length ? (
                              <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed text-slate-600">
                                {d.docs.notes.map((n) => (
                                  <li key={n}>{n}</li>
                                ))}
                              </ul>
                            ) : null}
                            {pins.length && pins.length <= 16 ? (
                              <table className="mt-3 w-full text-left text-[12px]">
                                <tbody>
                                  {pins.map((p) => (
                                    <tr key={p.id} className="border-t border-slate-100">
                                      <td className="py-1 pr-2 font-medium text-slate-800">{p.label}</td>
                                      <td className="py-1 text-slate-500">{ROLE_LABEL[p.role] || p.role}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {d.docs?.url ? (
                              <a href={d.docs.url} target="_blank" rel="noreferrer noopener" className="mt-2 inline-block font-medium text-slate-900 underline underline-offset-2">
                                Reference documentation
                              </a>
                            ) : null}
                            <p className="mt-2 text-[11.5px] text-slate-400">Simulation: not available</p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

        {cat === "all" || cat === "microcontrollers" ? (
          <section className="mb-6">
            <h2 className="mb-2 text-[13px] font-semibold text-slate-700">Board profiles</h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[560px] text-left text-[12.5px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Board</th>
                    <th className="px-3 py-2 font-medium">Logic</th>
                    <th className="px-3 py-2 font-medium">Max on a pin</th>
                    <th className="px-3 py-2 font-medium">I²C (SDA / SCL)</th>
                    <th className="px-3 py-2 font-medium">Serial default</th>
                    <th className="px-3 py-2 font-medium">Arduino board id</th>
                  </tr>
                </thead>
                <tbody>
                  {LAB_BOARDS.map((b) => (
                    <tr key={b.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium text-slate-900">{b.name}</td>
                      <td className="px-3 py-2 text-slate-700">{b.logicVoltage} V</td>
                      <td className="px-3 py-2 text-slate-700">{b.absoluteMaxInput} V</td>
                      <td className="px-3 py-2 text-slate-700">
                        {b.i2c.sda} / {b.i2c.scl}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{b.serial.defaultBaud}</td>
                      <td className="px-3 py-2 font-mono text-[11.5px] text-slate-600">{b.build.fqbn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
