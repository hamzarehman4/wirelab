/**
 * The whole Lab in a real browser: pages, saving to Postgres, compiling, running, files, versions.
 *
 * Needs `npm run build` first, plus Postgres and the compiler (`npm run services`). It starts the
 * built app on its own port with its own empty database (lab_browser_test), so your projects are
 * never touched. Uses Chrome, or the browser in CHROME_PATH.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium } from "playwright-core";
import { getComponentDef } from "../../lib/components.js";
import { pinWorld } from "../../lib/geometry.js";
import { migrate } from "../../scripts/migrate.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
try {
  process.loadEnvFile(path.join(root, ".env"));
} catch {
  /* settings come from the environment */
}
const PORT = Number(process.env.BROWSER_TEST_PORT) || 3313;
const URL_ = `http://127.0.0.1:${PORT}`;
const DB_NAME = "lab_browser_test";
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.pathname = `/${DB_NAME}`;
const shots = process.env.SCREENSHOT_DIR;

/** An OpenAI-compatible provider on this computer with two models; it wants the right key. */
const AI_KEY = "sk-browser-test-key-7788";
const ai = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    if (req.headers.authorization !== `Bearer ${AI_KEY}`) return res.writeHead(401).end(JSON.stringify({ error: { message: "bad key" } }));
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "small-model" }, { id: "large-model" }, { id: "text-embedding" }] }));
    const { model, messages } = JSON.parse(body);
    const sees = messages[0].content;
    const asked = messages.at(-1).content;
    const sketch = (pin) => `\`\`\`cpp file=sketch.ino\nvoid setup() {\n  pinMode(${pin}, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(${pin}, HIGH);\n}\n\`\`\``;
    const answer = /correct your suggestion/.test(asked)
      ? `Sorry, the LED is on pin 8.\n${sketch(8)}`
      : /doesn't compile/.test(asked)
        ? `1. ${/didn't compile[\s\S]*sketch\.ino:3 error/.test(sees) ? "I see the error" : "I see no error"}.\n2. Look at \`led1\`.\n\n${sketch(7)}`
        : `Hello from ${model}. I see ${sees.includes('Project: "Assistant"') ? "your project" : "nothing"}.`;
    const words = answer.split(/(?= )/);
    return res.end(`${words.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join("")}data: [DONE]\n\n`);
  });
});

let server;
let browser;
let db;
const problems = [];

before(async () => {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME])).rows.length) await admin.query(`CREATE DATABASE ${DB_NAME}`);
  await admin.end();
  db = new pg.Client({ connectionString: dbUrl.href });
  await db.connect();
  await migrate(db);
  await db.query("TRUNCATE projects, ai_connections CASCADE");

  const out = path.join(root, ".next", "standalone");
  cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
  cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });
  server = spawn(process.execPath, ["server.js"], { cwd: out, env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1", DATABASE_URL: dbUrl.href, AI_BASE_URL: "", AI_MODEL: "" }, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; ; i += 1) {
    if (await fetch(`${URL_}/api/projects`).then((r) => r.ok, () => false)) break;
    assert.ok(i < 100, "the app didn't start");
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), args: process.platform === "darwin" ? ["--use-angle=metal"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
}, { timeout: 60_000 });

after(async () => {
  // Now and then Chrome has quit but close() never hears of it.
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 5000))]);
  server?.kill();
  ai.close();
  ai.closeAllConnections();
  await db?.end();
});

/** A page that has seen the tour, on the light 2D bench unless `view` says otherwise. */
async function open(url, { view = "2d", tour = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(([v, t]) => {
    if (!localStorage.getItem("electronic-lab-layout")) localStorage.setItem("electronic-lab-layout", JSON.stringify({ view: v }));
    if (!t) localStorage.setItem("electronic-lab-tour", "done");
  }, [view, tour]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => problems.push(`${url}: ${e.message}`));
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && u.host !== `127.0.0.1:${PORT}`) problems.push(`${url}: went outside for ${u.href}`);
  });
  await page.goto(`${URL_}${url}`);
  return page;
}
const api = async (p, init) => (await fetch(`${URL_}/api${p}`, init && { method: init.method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) })).json();
const create = async (body) => (await api("/projects", { body })).project;
const shot = (page, name) => shots && (mkdirSync(shots, { recursive: true }), page.screenshot({ path: path.join(shots, `${name}.png`) }));
const saved = (page) => page.getByText("Saved", { exact: true }).waitFor();

/** Help with a compile error: the suggestion is checked, sent back, corrected, reviewed and applied. Needs a model set up. */
async function assistantHelps() {
  const p = await create({ name: "Help", board: "arduino-uno", starter: "blink" });
  await api(`/projects/${p.id}`, { method: "PATCH", body: { revision: p.revision, files: [{ name: "sketch.ino", content: "void setup() {\n  pinMode(8, OUTPUT)\n}\nvoid loop() {}\n" }] } });
  const page = await open(`/projects/${p.id}`);
  await page.locator('[data-run-button="run"]').click();
  const errors = page.getByRole("region", { name: "Compile errors" });
  await errors.locator("[data-ask-assistant]").click();
  const chat = page.locator("[data-chat]");
  await chat.locator("ol li").getByText("I see the error.").waitFor();
  await chat.locator('[data-check="problems"]').getByText(/D7, but nothing is wired to it/).waitFor();
  await chat.getByText("It compiles").waitFor();
  await shot(page, "assistant-check");
  await chat.getByRole("button", { name: "Ask it to correct this" }).click();
  await chat.locator('[data-check="ok"]').getByText("It compiles").waitFor();
  await chat.locator('[data-proposal="sketch.ino"]').last().getByRole("button").click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await errors.waitFor({ state: "detached" });
  await chat.getByRole("button", { name: "Applied. Review again" }).waitFor();
  await saved(page);
  assert.match((await api(`/projects/${p.id}`)).project.files[0].content, /digitalWrite\(8, HIGH\)/);

  await chat.locator('[data-ref="led1"]').click(); // a part named in an answer
  await page.getByRole("tab", { name: "Inspector" }).click();
  await page.locator("[data-inspector-name]").getByText("LED (red)").waitFor();
  await page.reload();
  await page.getByRole("tab", { name: "Assistant" }).click();
  await chat.getByText("Sorry, the LED is on pin 8.").waitFor(); // the conversation is still there
  await page.context().close();
}

test("the Lab in a browser", { timeout: 150_000 }, async (t) => {
  // First, alone: the page a new user sees.
  await t.test("first visit: pick an example, it opens and compiles, runs and stops", async () => {
    const page = await open("/");
    await page.getByText("Start from an example").waitFor();
    await shot(page, "home-empty");
    await page.getByRole("button", { name: /Blink.*Arduino Uno/ }).first().click();
    await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
    await page.locator('[data-run-button="run"]').click();
    await page.locator('[data-run-state="running"]').waitFor();
    await page.waitForFunction(() => /[1-9]/.test(document.querySelector("[data-run-clock]")?.textContent || ""));
    await shot(page, "running-2d");
    await page.locator('[data-run-button="stop"]').first().click();
    await page.locator('[data-run-button="run"]').waitFor();
    await page.context().close();
  });

  const flows = {
    "the quick tour leaves the tips readable, and Esc skips it for good": async () => {
      const p = await create({ name: "Tour", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`, { tour: true });
      const tour = page.locator("[data-lab-tour]");
      const tips = page.locator("[data-bench-status]");
      await tips.waitFor();
      for (const step of ["1", "2"]) {
        await page.locator(`[data-lab-tour="${step}"]`).waitFor();
        const [card, tip] = [await tour.boundingBox(), await tips.boundingBox()];
        assert.ok(card.y >= tip.y + tip.height, `step ${step} covers the tips`);
        await shot(page, `tour-${step}`);
        if (step === "1") await tour.getByRole("button", { name: "Next" }).click();
      }
      // Esc in a field or in a window on top is for that field or window.
      await page.getByPlaceholder("Search parts").press("Escape");
      await page.keyboard.press("ControlOrMeta+k");
      await page.locator("[data-palette]").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("[data-palette]").waitFor({ state: "detached" });
      assert.equal(await tour.count(), 1);
      await tour.getByText("Quick tour").click(); // out of the search box
      await page.keyboard.press("Escape");
      await tour.waitFor({ state: "detached" });
      await page.reload();
      await tips.waitFor();
      assert.equal(await tour.count(), 0);
      await page.context().close();
    },

    "code typed in the editor is saved to Postgres and survives a reload": async () => {
      const p = await create({ name: "Typing", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      await page.locator(".monaco-editor .view-line").first().click();
      await page.keyboard.press("Home");
      await page.keyboard.type("// hello from the browser\n");
      await page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
      await saved(page);
      const { rows } = await db.query("SELECT files->0->>'content' AS code, revision FROM projects WHERE id = $1", [p.id]);
      assert.match(rows[0].code, /^\/\/ hello from the browser\n/);
      await page.reload();
      await page.locator(".monaco-editor").getByText("hello from the browser").waitFor();
      await page.context().close();
    },
    "a mistake in the sketch is shown with its line": async () => {
      const p = await create({ name: "Broken", board: "arduino-uno", starter: "blink" });
      await api(`/projects/${p.id}`, { method: "PATCH", body: { revision: 1, files: [{ name: "sketch.ino", content: "void setup() {\n  oops();\n}\nvoid loop() {}\n" }] } });
      const page = await open(`/projects/${p.id}`);
      await page.locator('[data-run-button="run"]').click();
      await page.getByText(/'oops' was not declared/).first().waitFor();
      await page.context().close();
    },
    "a version can be named, and restored after a change": async () => {
      const p = await create({ name: "Versions", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      await page.getByRole("button", { name: /versions/i }).first().click();
      await page.getByLabel("Version name").fill("Good one");
      await page.getByRole("button", { name: "Save version" }).click();
      await page.getByText("Good one").waitFor();
      await api(`/projects/${p.id}`, { method: "PATCH", body: { revision: 1, files: [{ name: "sketch.ino", content: "// ruined" }] } });
      await page.reload();
      await page.getByRole("button", { name: /versions/i }).first().click();
      page.on("dialog", (d) => d.accept());
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith("/versions") && r.request().method() === "POST" && r.ok()),
        page.locator("li", { hasText: "Good one" }).getByRole("button", { name: /restore/i }).click()
      ]);
      assert.deepEqual((await api(`/projects/${p.id}`)).project.files, p.files);
      await page.context().close();
    },
    "projects page: download, import, copy, delete and restore": async () => {
      const p = await create({ name: "Lamp & co", board: "arduino-nano", starter: "blink" });
      const page = await open("/");
      const more = () => page.getByRole("button", { name: "More actions for Lamp & co", exact: true });
      await more().click();
      const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download" }).click()]);
      assert.equal(dl.suggestedFilename(), "lamp-co.lab.json");
      const file = path.join(os.tmpdir(), `lab-${process.pid}.lab.json`);
      await dl.saveAs(file);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).circuit, p.circuit);
      writeFileSync(file, readFileSync(file, "utf8").replace("Lamp & co", "Lamp again"));
      await page.locator("[data-import]").setInputFiles(file);
      await page.getByText('Imported "Lamp again".').waitFor();
      await more().click();
      await page.getByRole("button", { name: "Duplicate" }).click();
      await page.getByText("Lamp & co (copy)", { exact: true }).waitFor();
      await more().click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page.getByText(/Deleted "Lamp & co"/).waitFor();
      await page.getByRole("button", { name: "Undo" }).click();
      await more().waitFor();
      await shot(page, "home");
      await page.context().close();
    },
    "a guided project opens on its guide": async () => {
      const page = await open("/");
      const card = page.locator('[data-guided-card="blink"]');
      await card.getByRole("button").first().click();
      await page.locator('[data-guide="blink"]').waitFor();
      await shot(page, "guide");
      await page.context().close();
    },
    "parts library opens; a missing project says so": async () => {
      const parts = await open("/parts"); // drawn on the server too: a mismatch would be a page error
      await parts.getByText("HC-SR04").first().waitFor();
      await shot(parts, "parts");
      await parts.context().close();
      const page = await open("/projects/00000000-0000-4000-8000-000000000001");
      await page.getByText("This project doesn't exist or was deleted.").waitFor();
      await page.context().close();
    },
    "search adds a part, and wiring it lights up the pins that fit": async () => {
      const p = await create({ name: "Search", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      await page.locator('[data-part]').first().waitFor();
      await page.keyboard.press("Control+k");
      await page.keyboard.type("ultrasonic");
      await page.locator("[data-palette] [role=option]").first().waitFor();
      const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), page.keyboard.press("Enter")]);
      assert.ok(res.ok());
      const { project } = await api(`/projects/${p.id}`);
      const sonar = project.circuit.components.find((c) => c.type === "hc-sr04");
      assert.ok(sonar, "the sensor is on the bench and saved");
      await page.keyboard.press("0"); // everything in view
      await page.waitForTimeout(400);
      const at = async (part, pin) => {
        const def = getComponentDef(part.type);
        const w = pinWorld(def, def.pinById.get(pin), project.circuit.layout.components[part.id]);
        return page.locator('svg[aria-label="Circuit canvas"] > g').evaluate((g, q) => {
          const o = new DOMPoint(q.x, q.y).matrixTransform(g.getScreenCTM());
          return { x: o.x, y: o.y };
        }, w);
      };
      const from = await at(sonar, "VCC");
      await page.mouse.click(from.x, from.y);
      const uno = project.circuit.components.find((c) => c.type === "arduino-uno");
      await page.locator("[data-suggested]").first().waitFor();
      assert.deepEqual(await page.locator("[data-suggested]").evaluateAll((els) => els.map((e) => e.getAttribute("data-suggested"))), [`${uno.id}.5V`]);
      await shot(page, "pin-hints");
      const to = await at(uno, "5V");
      await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), page.mouse.click(to.x, to.y)]);
      const wires = (await api(`/projects/${p.id}`)).project.circuit.connections.map((c) => [c.from, c.to].sort().join(" "));
      assert.ok(wires.includes([`${sonar.id}.VCC`, `${uno.id}.5V`].sort().join(" ")), wires.join());
      await page.context().close();
    },
    "AI settings and assistant: connect, choose models, ask, switch, get help with an error, remove": async () => {
      const p = await create({ name: "Assistant", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      const seen = [];
      page.on("response", async (r) => r.url().includes("/api/ai") && seen.push(await r.text().catch(() => "")));
      await page.getByRole("tab", { name: "Assistant" }).click();
      await page.locator("[data-assistant-setup]").getByRole("button", { name: "Set up the assistant" }).click();
      await page.locator('[data-ai-provider="custom"]').click();
      await page.locator("[data-ai-url]").fill(`127.0.0.1:${ai.address().port}`);
      await page.locator("[data-ai-key]").fill("sk-wrong-key-000000");
      await page.locator("[data-ai-connect]").click();
      await page.getByText(/refused the key/).waitFor();
      await page.locator("[data-ai-key]").fill(AI_KEY);
      await page.locator("[data-ai-connect]").click();
      await page.locator('[data-ai-model="small-model"]').click();
      await page.locator('[data-ai-model="large-model"]').click();
      assert.equal(await page.locator("[data-ai-model]").count(), 2, "a model that can't chat isn't offered");
      await page.locator("[data-ai-test]").click();
      await page.locator('[data-ai-picked="large-model"] [data-test-result="ok"]').waitFor();
      await shot(page, "ai-form");
      await page.locator("[data-ai-save]").click();
      await page.locator("[data-ai-connection]").getByText("Key ending in 7788").waitFor();
      await shot(page, "ai-settings");
      await page.getByRole("button", { name: "Close" }).click();

      const ask = async (text) => {
        await page.getByLabel("Message the assistant").fill(text);
        await page.getByRole("button", { name: "Ask", exact: true }).click();
      };
      await ask("Hi");
      await page.getByText("Hello from small-model. I see your project.").waitFor();
      await page.locator("[data-ai-choice]").selectOption({ label: "large-model" });
      await ask("And you?");
      await page.getByText("Hello from large-model. I see your project.").waitFor();
      await shot(page, "assistant");
      await page.reload();
      await page.waitForFunction(() => document.querySelector("[data-ai-choice]")?.value.endsWith("|large-model")); // still chosen

      await assistantHelps();

      await page.goto(`${URL_}/`); // the same settings from the projects page
      await page.locator("[data-ai-open]").click();
      page.on("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Remove 127.0.0.1" }).click();
      await page.locator('[data-ai-provider="openai"]').waitFor();
      assert.equal((await db.query("SELECT count(*)::int AS n FROM ai_connections")).rows[0].n, 0);
      assert.ok(seen.length > 3 && !seen.join().includes(AI_KEY), "the key never comes back to the browser");
      await page.context().close();
    },
    "the theme can be changed and is kept": async () => {
      const p = await create({ name: "Night", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      const theme = () => page.evaluate(() => document.documentElement.dataset.theme || "light");
      await page.locator("[data-more-menu]").click();
      await page.locator("[data-theme-choice]").getByRole("button", { name: "Dark" }).click();
      assert.equal(await theme(), "dark");
      await page.goto(`${URL_}/parts`);
      assert.equal(await theme(), "dark");
      await page.context().close();
    },
    "a phone-sized window shows the whole top bar": async () => {
      const p = await create({ name: "Small", board: "arduino-uno", starter: "blink" });
      const page = await open(`/projects/${p.id}`);
      await page.setViewportSize({ width: 390, height: 800 });
      await page.locator('[data-run-button="run"]').waitFor();
      const box = await page.locator("[data-workspace-bar]").evaluate((b) => ({ need: b.scrollWidth, have: b.clientWidth }));
      assert.ok(box.need <= box.have, `needs ${box.need}px of ${box.have}px`);
      await page.goto(`${URL_}/`);
      const add = await page.getByRole("banner").getByRole("button", { name: "New project" }).boundingBox();
      assert.ok(add.x + add.width <= 390, `the projects page's last button ends at ${add.x + add.width}px`);
      await page.context().close();
    },
    "the 3D bench draws": async () => {
      const p = await create({ name: "Traffic light", board: "arduino-uno", starter: "traffic-light" });
      const page = await open(`/projects/${p.id}`, { view: "3d" });
      await page.locator("[data-bench-area] canvas").first().waitFor();
      await page.waitForTimeout(3000); // let the first frames draw
      if (shots) await shot(page, "bench-3d");
      const lit = await page.locator("[data-bench-area] canvas").first().evaluate((c) => c.width > 300 && c.height > 200);
      assert.ok(lit);
      await page.context().close();
    }
  };
  // Independent projects, so they can overlap.
  const queue = Object.entries(flows);
  const worker = async () => {
    for (let next; (next = queue.shift()); ) await t.test(next[0], next[1]);
  };
  await Promise.all([worker(), worker(), worker()]);

  await t.test("no page errors, and nothing was loaded from the internet", () => assert.deepEqual(problems, []));
});
