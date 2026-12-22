/** Copies the code editor (Monaco) into public/ so the Lab needs no CDN and works offline. */
import { cp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "node_modules", "monaco-editor");
const to = path.join(root, "public", "monaco");
const { version } = JSON.parse(await readFile(path.join(from, "package.json"), "utf8"));
const stamp = path.join(to, "version.txt");
const have = await readFile(stamp, "utf8").catch(() => "");
if (have !== version) {
  await cp(path.join(from, "min", "vs"), path.join(to, "vs"), { recursive: true });
  await cp(path.join(from, "LICENSE"), path.join(to, "LICENSE"));
  await writeFile(stamp, version);
  console.log(`Code editor ${version} copied to public/monaco.`);
}
