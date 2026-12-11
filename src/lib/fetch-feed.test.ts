import { describe, expect, it } from "vitest";
import type { CourseSource } from "./catalogue";
import { assertAllFetched, fetchFeed } from "./fetch-feed";

const source: CourseSource = {
  apiUrl: "https://slow.example.test/course/api/index.json",
  sourceUrl: "https://example.test/course",
};
const fast = { backoffMs: () => 0 };
const timeoutError = () =>
  Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

describe("fetchFeed", () => {
  it("retries a timeout a bounded number of times, then reports it", async () => {
    let calls = 0;
    const result = await fetchFeed(source, undefined, {
      ...fast,
      attempts: 3,
      fetchImpl: () => {
        calls++;
        return Promise.reject(timeoutError());
      },
    });
    expect(calls).toBe(3);
    expect(result).toEqual({ apiUrl: source.apiUrl, error: "timed out" });
  });

  it("recovers when a retry succeeds", async () => {
    let calls = 0;
    const result = await fetchFeed(source, undefined, {
      ...fast,
      fetchImpl: () =>
        ++calls === 1 ? Promise.reject(timeoutError()) : Promise.resolve(Response.json({ ok: 1 })),
    });
    expect("candidate" in result).toBe(true);
  });

  it("retries a 503 but not a 404", async () => {
    let calls = 0;
    const status = (code: number) => () => {
      calls++;
      return Promise.resolve(new Response("", { status: code, statusText: "x" }));
    };
    expect(await fetchFeed(source, undefined, { ...fast, fetchImpl: status(503) })).toMatchObject({
      error: "HTTP 503 x",
    });
    expect(calls).toBe(3);
    calls = 0;
    expect(await fetchFeed(source, undefined, { ...fast, fetchImpl: status(404) })).toMatchObject({
      error: "HTTP 404 x",
    });
    expect(calls).toBe(1);
  });

  it("reports a malformed body as a failure", async () => {
    const result = await fetchFeed(source, undefined, {
      ...fast,
      fetchImpl: () => Promise.resolve(new Response("<html>oops")),
    });
    expect(result).toMatchObject({ error: expect.stringContaining("not valid JSON") });
  });
});

describe("assertAllFetched", () => {
  it("fails naming the host and the reason when one host is down", async () => {
    const down = await fetchFeed(source, undefined, {
      ...fast,
      fetchImpl: () => Promise.reject(timeoutError()),
    });
    expect(() => assertAllFetched([down])).toThrow(/slow\.example\.test .*: timed out/);
  });

  it("passes when every feed was fetched", () => {
    expect(() => assertAllFetched([])).not.toThrow();
  });
});
