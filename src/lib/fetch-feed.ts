import type { Candidate, CatalogueEntry, CourseSource } from "./catalogue.ts";

export type FetchResult =
  | { candidate: Candidate; reused: boolean }
  | { apiUrl: string; error: string };

export interface FetchOptions {
  fetchImpl?: typeof fetch;
  attempts?: number;
  timeoutMs?: number;
  /** Delay before retry n (1-based). */
  backoffMs?: (attempt: number) => number;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const describe = (error: unknown): string => {
  if (error instanceof Error && error.name === "TimeoutError") return "timed out";
  return error instanceof Error ? error.message : String(error);
};

/** A transient failure is worth another attempt; a 4xx is not. */
class Permanent extends Error {}

async function attempt(
  { apiUrl, sourceUrl, agent }: CourseSource,
  previous: CatalogueEntry | undefined,
  { fetchImpl = fetch, timeoutMs = 15_000 }: FetchOptions,
): Promise<FetchResult> {
  const response = await fetchImpl(apiUrl, {
    headers: previous?.etag ? { "If-None-Match": previous.etag } : {},
    signal: AbortSignal.timeout(timeoutMs),
  });
  // 304: the body we already hold is still current, so reuse it verbatim.
  if (response.status === 304 && previous) {
    return {
      candidate: { apiUrl, sourceUrl, etag: previous.etag, feed: previous.feed, stored: true },
      reused: true,
    };
  }
  if (!response.ok) {
    const message = `HTTP ${response.status} ${response.statusText}`.trim();
    throw response.status < 500 && response.status !== 429
      ? new Permanent(message)
      : new Error(message);
  }
  const etag = response.headers.get("etag") ?? undefined;
  let feed: unknown;
  try {
    feed = await response.json();
  } catch (error) {
    throw new Error(`response is not valid JSON (${describe(error)})`, { cause: error });
  }
  return { candidate: { apiUrl, sourceUrl, agent, etag, feed }, reused: false };
}

/**
 * Fetch one feed, retrying a timeout, network error, 5xx or malformed body a
 * bounded number of times. Returns the last error rather than throwing, so the
 * caller can report every failing host at once.
 */
export async function fetchFeed(
  source: CourseSource,
  previous: CatalogueEntry | undefined,
  options: FetchOptions = {},
): Promise<FetchResult> {
  const { attempts = 3, backoffMs = (n) => 1000 * 2 ** (n - 1) } = options;
  let error = "no attempt made";
  for (let n = 1; n <= attempts; n++) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- retries are sequential
      return await attempt(source, previous, options);
    } catch (caught) {
      error = describe(caught);
      if (caught instanceof Permanent) break;
      // oxlint-disable-next-line no-await-in-loop -- retries are sequential
      if (n < attempts) await sleep(backoffMs(n));
    }
  }
  return { apiUrl: source.apiUrl, error };
}

/**
 * Throw if any feed could not be fetched. Writing the catalogue without a
 * host's courses would publish a site with them missing, so the sync stops and
 * the committed catalogue (and the live site) stay as they were.
 */
export function assertAllFetched(results: FetchResult[]): void {
  const failed = results.filter((r): r is { apiUrl: string; error: string } => "error" in r);
  if (failed.length === 0) return;
  const lines = failed.map(({ apiUrl, error }) => `  ${new URL(apiUrl).host} ${apiUrl}: ${error}`);
  throw new Error(
    `${failed.length} feed${failed.length === 1 ? "" : "s"} unreachable; catalogue left unchanged:\n${lines.join("\n")}`,
  );
}
