"use client";

import { memo, useMemo } from "react";
import { simpleMarkdownToHtml } from "../lib/markdown";

/**
 * An answer from the assistant. The buttons in it (Copy, and the names of parts, pins and lines)
 * carry data-copy and data-ref; whoever shows the answer handles the clicks.
 * @param {{ content: string; className?: string; refOf?: (code: string) => { ref: string, title: string } | null }} props
 */
export default memo(function Markdown({ content, className = "", refOf }) {
  const html = useMemo(() => simpleMarkdownToHtml(content, { refOf }), [content, refOf]);
  if (!html) return null;
  return <div className={`space-y-2 break-words text-[13px] leading-relaxed text-slate-800 ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
});
