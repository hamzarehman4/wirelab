"use client";

import { useMemo } from "react";
import { simpleMarkdownToHtml } from "../lib/markdown";

/** @param {{ content: string; className?: string }} props */
export default function Markdown({ content, className = "" }) {
  const html = useMemo(() => simpleMarkdownToHtml(content), [content]);
  if (!html) return null;

  return (
    <article
      className={`space-y-3 text-sm ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
