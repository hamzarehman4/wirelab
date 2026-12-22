/** Minimal markdown → HTML for the assistant's answers (headings, lists, code, emphasis). */

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * @param {string} markdown
 */
export function simpleMarkdownToHtml(markdown) {
  const src = String(markdown || "").trim();
  if (!src) return "";

  const blocks = [];
  const lines = src.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^```/.test(line)) {
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(`<pre class="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^#{1,3}\s/.test(line)) {
      const level = line.match(/^#+/)?.[0].length || 1;
      const tag = level === 1 ? "h2" : level === 2 ? "h3" : "h4";
      blocks.push(`<${tag} class="font-semibold text-slate-900">${inlineFormat(escapeHtml(line.replace(/^#+\s*/, "")))}</${tag}>`);
      i++;
      continue;
    }

    if (/^[-*]\s/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i])) {
        items.push(`<li>${inlineFormat(escapeHtml(lines[i].replace(/^[-*]\s*/, "")))}</li>`);
        i++;
      }
      blocks.push(`<ul class="list-disc space-y-1 pl-5">${items.join("")}</ul>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !/^#{1,3}\s/.test(lines[i]) && !/^[-*]\s/.test(lines[i]) && !/^```/.test(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(`<p class="leading-relaxed text-slate-700">${inlineFormat(escapeHtml(para.join(" ")))}</p>`);
  }

  return blocks.join("\n");
}

/** @param {string} safeText — already HTML-escaped */
function inlineFormat(safeText) {
  return safeText
    .replace(/`([^`]+)`/g, "<code class=\"rounded bg-slate-100 px-1 py-0.5 text-[0.85em]\">$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "<a href=\"$2\" class=\"text-cyan-700 underline\" target=\"_blank\" rel=\"noopener noreferrer\">$1</a>");
}
