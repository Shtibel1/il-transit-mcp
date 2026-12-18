import { readFileSync } from "node:fs";
import { SCENARIOS, fixtureKey } from "./scenarios.mjs";

const dir = new URL("./fixtures/", import.meta.url);
const manifest: Record<string, { file: string; status: number }> = JSON.parse(
  readFileSync(new URL("manifest.json", dir), "utf8"),
);

export interface FixtureFetch {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
  calls: string[];
}

/** A fetch that replays recorded Open Bus Stride API responses and fails loudly on anything unrecorded (no live network). */
export function fixtureFetch(): FixtureFetch {
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const key = fixtureKey(String(input), init ?? {});
    fn.calls.push(key);
    const hit = manifest[key];
    if (!hit) throw new Error(`No recorded fixture for ${key}`);
    return new Response(readFileSync(new URL(hit.file, dir), "utf8"), {
      status: hit.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as FixtureFetch;
  fn.calls = [];
  return fn;
}

export const NOW = new Date(SCENARIOS.now);
