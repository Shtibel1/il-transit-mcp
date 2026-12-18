import { describe, expect, it } from "vitest";
import { TtlCache } from "../src/lib/cache.js";

describe("TtlCache", () => {
  it("caches values until TTL expires", async () => {
    let now = 1000;
    const cache = new TtlCache<number>(500, 10, () => now);
    let calls = 0;
    const load = () => Promise.resolve(++calls);

    expect(await cache.getOrCreate("a", load)).toBe(1);
    expect(await cache.getOrCreate("a", load)).toBe(1);
    now += 500;
    expect(await cache.getOrCreate("a", load)).toBe(2);
  });

  it("supports per-call TTL override", async () => {
    let now = 1000;
    const cache = new TtlCache<number>(5000, 10, () => now);
    let calls = 0;
    expect(await cache.getOrCreate("short", () => Promise.resolve(++calls), 100)).toBe(1);
    now += 150;
    expect(await cache.getOrCreate("short", () => Promise.resolve(++calls), 100)).toBe(2);
  });

  it("deduplicates concurrent in-flight requests", async () => {
    const cache = new TtlCache<string>(10_000);
    let calls = 0;
    const create = () =>
      new Promise<string>((resolve) => {
        calls++;
        setTimeout(() => resolve("ok"), 10);
      });

    const [a, b, c] = await Promise.all([
      cache.getOrCreate("k", create),
      cache.getOrCreate("k", create),
      cache.getOrCreate("k", create),
    ]);
    expect([a, b, c]).toEqual(["ok", "ok", "ok"]);
    expect(calls).toBe(1);
  });

  it("evicts rejected promises immediately so errors are never cached", async () => {
    const cache = new TtlCache<string>(10_000);
    let attempt = 0;
    await expect(
      cache.getOrCreate("fail", () => {
        attempt++;
        return Promise.reject(new Error("boom"));
      }),
    ).rejects.toThrow("boom");

    expect(cache.size).toBe(0);
    const ok = await cache.getOrCreate("fail", () => {
      attempt++;
      return Promise.resolve("recovered");
    });
    expect(ok).toBe("recovered");
    expect(attempt).toBe(2);
  });

  it("evicts oldest entries when maxEntries is reached", async () => {
    const cache = new TtlCache<number>(10_000, 2);
    await cache.getOrCreate("a", () => Promise.resolve(1));
    await cache.getOrCreate("b", () => Promise.resolve(2));
    await cache.getOrCreate("c", () => Promise.resolve(3));
    expect(cache.size).toBe(2);

    let reloaded = false;
    await cache.getOrCreate("a", () => {
      reloaded = true;
      return Promise.resolve(10);
    });
    expect(reloaded).toBe(true);
  });

  it("bypasses cache when ttlMs is 0 or maxEntries is 0", async () => {
    const disabled = new TtlCache<number>(0);
    expect(disabled.enabled).toBe(false);
    let n = 0;
    expect(await disabled.getOrCreate("x", () => Promise.resolve(++n))).toBe(1);
    expect(await disabled.getOrCreate("x", () => Promise.resolve(++n))).toBe(2);

    const zeroMax = new TtlCache<number>(1000, 0);
    expect(zeroMax.enabled).toBe(false);
  });

  it("clears all entries on clear()", async () => {
    const cache = new TtlCache<number>(10_000);
    await cache.getOrCreate("x", () => Promise.resolve(42));
    await cache.getOrCreate("y", () => Promise.resolve(99));
    expect(cache.size).toBe(2);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
