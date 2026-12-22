"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LabMark, LabWordmark } from "./LabMark";
import { LabIcon } from "./labUi";

const AiSettings = dynamic(() => import("./AiSettings"), { ssr: false });

/**
 * Pieces shared by the Projects and Parts pages. Each page opens with a navy "board" band (the
 * solder mask, with cyan copper and white silkscreen), and the rest sits on the light bench below it.
 */

const focusDark = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-trace focus-visible:ring-offset-2 focus-visible:ring-offset-mask";
const focusLight = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-trace-ink focus-visible:ring-offset-2";

/** On the board band. */
export const btnCyan = `inline-flex items-center justify-center gap-2 rounded-lg bg-trace px-3.5 text-[13.5px] font-semibold text-mask transition-colors hover:bg-[#5fe0ff] disabled:cursor-not-allowed disabled:opacity-50 ${focusDark}`;
export const btnGhost = `inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-3.5 text-[13.5px] font-medium text-silk transition-colors hover:border-white/30 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50 ${focusDark}`;
/** On the bench. */
export const btnInk = `inline-flex items-center justify-center gap-2 rounded-lg bg-mask px-3.5 text-[13px] font-semibold text-silk transition-colors hover:bg-[#22345a] disabled:cursor-not-allowed disabled:opacity-50 ${focusLight}`;
export const btnLine = `inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-[#c3cddb] disabled:cursor-not-allowed disabled:opacity-50 ${focusLight}`;
export { focusDark, focusLight };

/** The top bar on the board band: mark, Projects | Parts library, the page's own actions. */
export function LabSubnav({ action }) {
  const pathname = usePathname();
  const [aiOpen, setAiOpen] = useState(false);
  const closeAi = useCallback(() => setAiOpen(false), []);
  const items = [
    { href: "/", label: "Projects" },
    { href: "/parts", label: "Parts", rest: " library" }
  ];
  return (
    <div className="relative z-10 flex items-center gap-1.5 border-b border-white/10 px-3 sm:gap-4 sm:px-8">
      <Link href="/" className={`flex shrink-0 items-center gap-2.5 rounded-md py-3.5 sm:mr-4 ${focusDark}`} aria-label="WireLab home">
        <LabMark size={26} tone="dark" />
        <LabWordmark tone="dark" className="hidden text-[17px] stretch-wide sm:inline" />
      </Link>
      <nav className="flex self-stretch" aria-label="WireLab">
        {items.map((it) => {
          const active = pathname === it.href;
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex items-center whitespace-nowrap px-2 text-[13.5px] sm:px-3 transition-colors ${focusDark} ${active ? "font-semibold text-silk" : "text-silk-muted hover:text-silk"}`}
            >
              {it.label}
              {it.rest ? <span className="hidden whitespace-pre sm:inline">{it.rest}</span> : null}
              {active ? <span className="absolute inset-x-2 -bottom-px sm:inset-x-3 h-[2px] rounded-full bg-trace" aria-hidden /> : null}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-1.5 py-2.5 sm:gap-2.5">
        <button type="button" onClick={() => setAiOpen(true)} className={`${btnGhost} h-9 shrink-0 whitespace-nowrap !px-2.5 lg:!px-3.5`} aria-label="AI settings" title="AI settings: connect a model for the assistant" data-ai-open>
          <LabIcon name="sparkle" className="h-4 w-4" />
          <span className="hidden lg:inline">AI settings</span>
        </button>
        {action}
      </div>
      {aiOpen ? <AiSettings onClose={closeAi} /> : null}
    </div>
  );
}

/** The navy band a page opens with: the top bar, then the page's heading area. */
export function BoardBand({ action, children, art = null }) {
  return (
    <header className="relative overflow-hidden bg-mask text-silk">
      {art}
      <LabSubnav action={action} />
      <div className="relative mx-auto w-full max-w-[1200px] px-4 sm:px-8">{children}</div>
    </header>
  );
}

const SUPPORT_MARK = {
  runs: <span className="inline-block h-2 w-2 rounded-full bg-trace-ink" aria-hidden />,
  estimated: <span className="inline-block h-2 w-2 rounded-full border-[1.5px] border-ink-muted" aria-hidden />,
  visual: <span className="inline-block h-[1.5px] w-2 bg-ink-muted" aria-hidden />
};

/** How a part takes part when you press Start: runs with the sketch, estimated, or only drawn. */
export function SupportTag({ support, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={support.detail}>
      {SUPPORT_MARK[support.id]}
      {support.label}
    </span>
  );
}
