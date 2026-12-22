"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { listComponentsByCategory } from "../lib/components";
import { searchItems } from "../lib/search";
import { partSupport } from "../lib/support";
import { PartPicture } from "./LabPanels";
import { LabIcon } from "./labUi";

/**
 * Ctrl / ⌘ K: type "servo" and it's on the bench, or type what you want to do. Whatever is typed can
 * also go to the assistant as a question.
 *
 * @param {{ actions: Array<{ id: string; label: string; text?: string; keywords?: string; icon: string; run: () => void }>;
 *   onAdd: (type: string) => void; onAsk: (text: string) => void; onClose: () => void; thumbs: Record<string, string> }} props
 */
export default function CommandPalette({ actions, onAdd, onAsk, onClose, thumbs }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const listRef = useRef(null);
  const back = useRef(typeof document === "undefined" ? null : document.activeElement);

  const parts = useMemo(
    () =>
      listComponentsByCategory().flatMap((c) =>
        c.items.map((def) => ({ id: `part:${def.type}`, kind: "part", label: def.name, text: def.description, keywords: `${def.type} ${c.label}`, def, hint: partSupport(def.type).label, run: () => onAdd(def.type) }))
      ),
    [onAdd]
  );
  const query = q.trim();
  const groups = useMemo(() => {
    const doing = searchItems(actions, query, 8);
    const adding = query ? searchItems(parts, query, 12) : [];
    const ask = query ? [{ id: "ask", label: `Ask the assistant: “${query}”`, icon: "sparkle", run: () => onAsk(query) }] : [];
    const list = [
      { title: "Add to the bench", items: adding },
      { title: "Do", items: doing },
      { title: "Ask", items: ask }
    ];
    return list.filter((g) => g.items.length);
  }, [query, actions, parts, onAsk]);
  const flat = groups.flatMap((g) => g.items);
  const current = Math.min(at, flat.length - 1);

  useEffect(() => {
    const el = back.current;
    return () => el?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current, query]);

  const run = (item) => {
    if (!item) return;
    onClose();
    item.run();
  };
  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = flat.length;
      if (n) setAt((current + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      run(flat[current]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") e.preventDefault(); // the list is driven from the box
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-center bg-[#0d1729]/50 px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Search parts and actions" className="wl-pop flex max-h-[min(560px,70vh)] w-full max-w-xl flex-col self-start overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-2xl" data-palette>
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4">
          <LabIcon name="search" className="h-4 w-4 shrink-0 text-slate-500" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Add a part, or say what to do"
            className="h-[52px] w-full bg-transparent text-[15px] text-slate-900 placeholder:text-slate-500 focus:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={flat[current] ? `palette-${flat[current].id}` : undefined}
            aria-label="Search parts and actions"
          />
        </div>
        <div ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {groups.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              <div className="px-2.5 pb-1 pt-2 text-[12px] text-slate-500">{g.title}</div>
              {g.items.map((item) => {
                const i = flat.indexOf(item);
                const on = i === current;
                return (
                  <div
                    key={item.id}
                    id={`palette-${item.id}`}
                    role="option"
                    aria-selected={on}
                    onMouseMove={() => i !== at && setAt(i)}
                    onClick={() => run(item)}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 ${on ? "bg-accent-soft" : ""}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      {item.kind === "part" ? <PartPicture def={item.def} thumbs={thumbs} size={32} /> : <LabIcon name={item.icon} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-slate-900">{item.label}</span>
                      {item.text ? <span className="block truncate text-[12px] text-slate-500">{item.text}</span> : null}
                    </span>
                    {item.hint ? <span className="shrink-0 text-[12px] text-slate-500">{item.hint}</span> : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
