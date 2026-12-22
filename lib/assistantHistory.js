/** The conversation so far, as the model gets it back with the next question. */

const codeBlock = (c) => `\`\`\`cpp file=${c.file}\n${c.content.trimEnd()}\n\`\`\``;

/**
 * The newest suggestion goes back whole while it isn't applied, so "make it slower" has something to
 * change. Applied ones are in the project already; older ones are only mentioned.
 */
export function historyFor(messages) {
  const newest = messages.findLastIndex((m) => m.code?.length || m.circuit);
  return messages
    .map((m, i) => {
      if (m.error || !m.text) return null;
      if (m.role === "user") return { role: "user", content: m.text };
      const bits = [m.text];
      for (const c of m.code || []) {
        if (m.applied?.code?.includes(c.file)) bits.push(`(I proposed new contents for ${c.file}, and the user applied it.)`);
        else bits.push(i === newest ? `(Not applied yet:)\n${codeBlock(c)}` : `(I proposed new contents for ${c.file}; the user didn't apply it.)`);
      }
      if (m.circuit) {
        const { add, connect, remove, summary } = m.circuit;
        if (m.applied?.circuit) bits.push("(I proposed a circuit change, and the user applied it.)");
        else bits.push(i === newest ? `(Not applied yet:)\n\`\`\`lab-circuit\n${JSON.stringify({ summary, add, connect, remove })}\n\`\`\`` : "(I proposed a circuit change; the user didn't apply it.)");
      }
      return { role: "assistant", content: bits.join("\n\n") };
    })
    .filter(Boolean);
}

/** The answer while it is being written: suggestions become cards at the end, so show how far they are. */
export function streamingView(raw) {
  const shown = [];
  let writing = null;
  let block = null; // the fence we are in: "text" is shown as it is, "proposal" is counted
  for (const line of raw.split("\n")) {
    const fence = line.match(/^\s*```(.*)$/);
    if (!block && fence) {
      const info = fence[1];
      if (/lab-circuit/i.test(info)) writing = { what: "the circuit change", lines: 0 };
      else if (/\bfile\s*=/i.test(info)) writing = { what: info.match(/file\s*=\s*["']?([^\s"'`]+)/i)?.[1] || "a file", lines: 0 };
      block = writing ? "proposal" : "text";
      shown.push(writing ? "" : line);
    } else if (block === "proposal") {
      if (fence) block = writing = null;
      else writing.lines += 1;
    } else {
      if (fence) block = null;
      shown.push(line);
    }
  }
  if (!block && /^\s*`{1,2}$/.test(shown.at(-1) || "")) shown.pop(); // a fence that has only begun
  return { text: shown.join("\n").replace(/\n{3,}/g, "\n\n").trim(), writing };
}
