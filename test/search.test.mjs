/** The Ctrl / ⌘ K search box. */
import assert from "node:assert/strict";
import test from "node:test";

import { searchItems } from "../lib/search.js";

const items = [
  { label: "Push button", text: "Closes while pressed" },
  { label: "Servo SG90", text: "Small 180° servo" },
  { label: "Servo MG996R (metal gear)", text: "Strong servo" },
  { label: "Motor driver", text: "Drives motors, not a servo" }
];
const labels = (q, n) => searchItems(items, q, n).map((i) => i.label);

test("a match in the name comes before one in the description", () => {
  assert.deepEqual(labels("servo"), ["Servo SG90", "Servo MG996R (metal gear)", "Motor driver"]);
});

test("every word has to match, in any order and any case", () => {
  assert.deepEqual(labels("METAL serv"), ["Servo MG996R (metal gear)"]);
  assert.deepEqual(labels("servo banana"), []);
});

test("nothing typed lists the first few as given", () => {
  assert.deepEqual(labels("  ", 2), ["Push button", "Servo SG90"]);
});
