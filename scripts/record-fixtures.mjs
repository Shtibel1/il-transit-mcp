// Re-record test/fixtures from the live Open Bus Stride API:  npm run record-fixtures
// Pass `--only <regex>` to re-record a subset of scenarios and keep the rest of the manifest.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { StrideClient } from "../dist/index.js";
import { SCENARIOS, fixtureKey } from "../test/scenarios.mjs";

const dir = new URL("../test/fixtures/", import.meta.url);
mkdirSync(dir, { recursive: true });
const onlyIdx = process.argv.indexOf("--only");
const only = onlyIdx > 0 ? new RegExp(process.argv[onlyIdx + 1] ?? "") : null;
const manifestUrl = new URL("manifest.json", dir);
const manifest = only && existsSync(manifestUrl) ? JSON.parse(readFileSync(manifestUrl, "utf8")) : {};

const recordingFetch = async (input, init) => {
  const res = await fetch(input, init);
  const body = await res.text();
  const url = new URL(String(input));
  const key = fixtureKey(url, init);
  const slug = url.pathname.split("/").filter(Boolean).slice(0, 2).join("-") || "root";
  const file = `${slug.replace(/[^\w.-]+/g, "_")}-${createHash("sha1").update(key).digest("hex").slice(0, 10)}.json`;
  writeFileSync(new URL(file, dir), body);
  manifest[key] = { file, status: res.status };
  return new Response(body, { status: res.status, headers: { "Content-Type": "application/json" } });
};

const client = new StrideClient({
  fetch: recordingFetch,
  cacheTtlMs: 60_000,
  retries: 3,
  retryDelayMs: 1000,
  timeoutMs: 60_000,
  now: () => new Date(SCENARIOS.now),
});

let failed = 0;
for (const s of SCENARIOS.cases.filter((c) => !only || only.test(c.name))) {
  try {
    const out = await s.run(client);
    console.log(`=== ${s.name}: ${JSON.stringify(out).slice(0, 160)}`);
  } catch (err) {
    failed++;
    console.error(`=== ${s.name} FAILED: ${err.message}`);
  }
}

const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(manifestUrl, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`\nRecorded ${Object.keys(sorted).length} exchanges, ${failed} scenario(s) failed.`);
process.exit(failed ? 1 : 0);
