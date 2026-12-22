/**
 * Markdown → HTML for the assistant's answers: headings, nested lists, tables, quotes, code, emphasis
 * and the simple formulas models like to write as LaTeX. Everything is escaped first, so an answer
 * can't bring its own markup.
 *
 * `refOf` turns `inline code` that names something in the project ("led1", "uno.D9", "sketch.ino:12")
 * into a button; the page decides what pressing it does (data-ref).
 */

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([^`]*)$/;
const ITEM = /^(\s*)(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const QUOTE = /^\s{0,3}>\s?/;

const escapeHtml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const indentOf = (line) => line.match(/^\s*/)[0].replace(/\t/g, "    ").length;

/**
 * @param {string} markdown
 * @param {{ refOf?: (code: string) => { ref: string, title: string } | null }} [opts]
 */
export function simpleMarkdownToHtml(markdown, { refOf } = {}) {
  const src = String(markdown || "").trim();
  return src ? blocks(src.split(/\r?\n/), refOf) : "";
}

function startsBlock(lines, i) {
  const line = lines[i];
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || ITEM.test(line) || QUOTE.test(line) || isTable(lines, i);
}

const isTable = (lines, i) => lines[i].includes("|") && lines[i + 1]?.includes("-") && TABLE_RULE.test(lines[i + 1]);

function blocks(lines, refOf, tight = false) {
  const out = [];
  const inline = (text) => inlineFormat(text, refOf);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fence = line.match(FENCE);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !(lines[i].trim().startsWith(fence[2]) && !lines[i].trim().replace(/[`~]/g, ""))) {
        body.push(lines[i].startsWith(fence[1]) ? lines[i].slice(fence[1].length) : lines[i].trimStart());
        i += 1;
      }
      i += 1;
      out.push(`<div class="overflow-hidden rounded-lg border border-slate-200 bg-slate-50" data-code><div class="flex justify-end px-1.5 pt-1"><button type="button" data-copy class="rounded px-1.5 py-0.5 text-[11.5px] font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-900">Copy</button></div><pre class="overflow-x-auto px-3 pb-2.5 font-mono text-[12px] leading-relaxed text-slate-800"><code>${escapeHtml(body.join("\n"))}</code></pre></div>`);
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      const tag = `h${Math.min(heading[1].length + 1, 5)}`;
      out.push(`<${tag} class="font-semibold text-slate-900">${inline(heading[2])}</${tag}>`);
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      out.push('<hr class="border-slate-200" />');
      i += 1;
      continue;
    }

    if (isTable(lines, i)) {
      const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(cells(lines[i++]));
      const row = (list, tag, cls) => `<tr class="border-b border-slate-200">${head.map((_, k) => `<${tag} class="px-2 py-1 text-left align-top ${cls}">${inline(list[k] || "")}</${tag}>`).join("")}</tr>`;
      out.push(`<div class="overflow-x-auto"><table class="w-full border-collapse text-[12px]"><thead>${row(head, "th", "font-semibold text-slate-900")}</thead><tbody>${rows.map((r) => row(r, "td", "text-slate-700")).join("")}</tbody></table></div>`);
      continue;
    }

    if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && lines[i].trim() && (QUOTE.test(lines[i]) || !startsBlock(lines, i))) body.push(lines[i++].replace(QUOTE, ""));
      out.push(`<blockquote class="space-y-2 border-l-2 border-slate-300 pl-3 text-slate-600">${blocks(body, refOf)}</blockquote>`);
      continue;
    }

    if (ITEM.test(line)) {
      const { html, next } = list(lines, i, refOf);
      out.push(html);
      i = next;
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && (!para.length || !startsBlock(lines, i))) {
      para.push(inline(lines[i].trim()) + (/ {2}$|\\$/.test(lines[i]) ? "<br />" : ""));
      i += 1;
    }
    const text = para.join(" ");
    out.push(tight && !out.length ? text : `<p class="leading-relaxed">${text}</p>`);
  }
  return out.join("\n");
}

/** A list from line `i`: what is indented under an item belongs to it, however deep. */
function list(lines, i, refOf) {
  const first = lines[i].match(ITEM);
  const base = indentOf(lines[i]);
  const ordered = first[3] !== undefined;
  const items = [];
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list, unless the list goes on after it.
      let k = i + 1;
      while (k < lines.length && !lines[k].trim()) k += 1;
      const m = lines[k]?.match(ITEM);
      const goesOn = k < lines.length && (indentOf(lines[k]) > base + 1 || (m && indentOf(lines[k]) >= base && (m[3] !== undefined) === ordered));
      if (!goesOn) break;
      items.at(-1).push("");
      i = k;
      continue;
    }
    const m = line.match(ITEM);
    if (m && indentOf(line) <= base + 1) {
      if (indentOf(line) < base || (m[3] !== undefined) !== ordered) break;
      items.push([m[4]]);
    } else if (indentOf(line) > base) {
      items.at(-1).push(line);
    } else if (startsBlock(lines, i) || !lines[i - 1].trim()) {
      break;
    } else {
      items.at(-1).push(line); // the item's text, wrapped
    }
    i += 1;
  }
  const inner = (item) => {
    const deep = item.slice(1).filter((l) => l.trim()).map(indentOf);
    const cut = deep.length ? Math.min(...deep) : 0;
    return blocks([item[0], ...item.slice(1).map((l) => l.replace(/\t/g, "    ").slice(Math.min(cut, indentOf(l))))], refOf, true);
  };
  const start = ordered && Number(first[3]) !== 1 ? ` start="${Number(first[3])}"` : "";
  const html = `<${ordered ? "ol" : "ul"}${start} class="${ordered ? "list-decimal" : "list-disc"} space-y-1 pl-5">${items.map((it) => `<li>${inner(it)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`;
  return { html, next: i };
}

const SYMBOLS = { Omega: "Ω", mu: "µ", times: "×", cdot: "·", div: "÷", approx: "≈", pm: "±", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", Delta: "Δ", pi: "π", rightarrow: "→", to: "→", quad: " ", qquad: " ", circ: "°", degree: "°", left: "", right: "", displaystyle: "" };

/** "\frac{5 - 2}{0.02} = 150\,\Omega" → "(5 - 2) / 0.02 = 150 Ω". */
function plainMath(tex) {
  const group = (s) => (/^[\w.,%Ωµ\\ ]*$/.test(s.trim()) ? s.trim() : `(${s.trim()})`);
  let s = tex.replace(/\\(?:text|mathrm|mathbf|operatorname|mathit)\s*\{([^{}]*)\}/g, "$1").replace(/_\{([^{}]*)\}/g, "_$1");
  for (let n = 0; n < 4; n += 1) s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => `${group(a)} / ${group(b)}`);
  return s
    .replace(/\\([A-Za-z]+)/g, (whole, name) => (Object.hasOwn(SYMBOLS, name) ? SYMBOLS[name] : name))
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\([%$&#_{}])/g, "$1")
    .replace(/\^\{?2\}?/g, "²")
    .replace(/\s+/g, " ")
    .trim();
}

function inlineFormat(raw, refOf) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const text = String(raw)
    .replaceAll("\u0000", "")
    .replace(/(`+)(.+?)\1(?!`)/g, (_, _ticks, body) => {
      const code = body.trim();
      const hit = refOf?.(code);
      if (!hit) return keep(`<code class="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.88em] text-slate-900">${escapeHtml(code)}</code>`);
      return keep(`<button type="button" data-ref="${escapeHtml(hit.ref)}" title="${escapeHtml(hit.title)}" class="rounded bg-accent-soft px-1 py-0.5 font-mono text-[0.88em] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">${escapeHtml(code)}</button>`);
    })
    .replace(/\\\((.+?)\\\)|\\\[(.+?)\\\]|\$\$(.+?)\$\$/g, (_, a, b, c) => plainMath(a ?? b ?? c))
    .replace(/\$([^$\n]*\\[A-Za-z][^$\n]*)\$/g, (_, a) => plainMath(a));
  return escapeHtml(text)
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<strong class=\"font-semibold text-slate-900\">$1</strong>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]*?)(?<=\S)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" class="text-accent underline underline-offset-2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_, n) => kept[Number(n)]);
}
