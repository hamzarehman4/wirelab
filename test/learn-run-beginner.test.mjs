import assert from "node:assert/strict";
import test from "node:test";

import { SCRIPT, runTrack } from "./learn-bench.mjs";
import { learnLib } from "./helpers.mjs";

test("every guided project has a run script", async () => {
  assert.deepEqual(Object.keys(SCRIPT).sort(), (await learnLib()).GUIDED.map((p) => p.id).sort());
});

await runTrack("beginner");
