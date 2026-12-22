/**
 * Matching for the search box (Ctrl / ⌘ K): every typed word has to appear; a match at the start of
 * the name beats one inside it, and the name beats the description.
 */

const words = (s) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}²]+/u).filter(Boolean);

function score(item, query) {
  const label = String(item.label).toLowerCase();
  const inLabel = words(item.label);
  const rest = `${item.text || ""} ${item.keywords || ""}`.toLowerCase();
  let total = 0;
  for (const w of query) {
    if (inLabel.some((x) => x === w)) total += 6;
    else if (inLabel.some((x) => x.startsWith(w))) total += 4;
    else if (label.includes(w)) total += 2;
    else if (rest.includes(w)) total += 1;
    else return 0;
  }
  return total;
}

/**
 * @template {{ label: string; text?: string; keywords?: string }} T
 * @param {T[]} items
 * @param {string} text
 * @param {number} [limit]
 * @returns {T[]} best first; with nothing typed, the first `limit` as given
 */
export function searchItems(items, text, limit = 40) {
  const query = words(text);
  if (!query.length) return items.slice(0, limit);
  return items
    .map((item, i) => ({ item, i, s: score(item, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}
