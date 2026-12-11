import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type Candidate,
  type CatalogueEntry,
  entrySchema,
  sourceSchema,
  validateCatalogue,
} from "../src/lib/catalogue.ts";
import { assertAllFetched, fetchFeed } from "../src/lib/fetch-feed.ts";

const sourcesPath = resolve("src/data/sources.json");
const outputPath = resolve("src/data/catalogue.json");

const sources = sourceSchema.array().parse(JSON.parse(await readFile(sourcesPath, "utf8")));

// Previous run's entries, keyed by feed URL, so an unchanged course can be
// revalidated with a conditional request rather than refetched and reparsed.
const cached = new Map<string, CatalogueEntry>(
  entrySchema
    .array()
    .catch([])
    .parse(JSON.parse(await readFile(outputPath, "utf8").catch(() => "[]")))
    .map((entry) => [entry.apiUrl, entry]),
);

const results = await Promise.all(
  sources.map((source) => fetchFeed(source, cached.get(source.apiUrl))),
);

// A host that cannot be reached would otherwise drop its courses from the
// written catalogue. Fail before writing, so the committed catalogue and the
// live site keep the last good copy.
try {
  assertAllFetched(results);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const fetched = results.filter(
  (r): r is { candidate: Candidate; reused: boolean } => "candidate" in r,
);
const { entries, rejected } = validateCatalogue(fetched.map((r) => r.candidate));

// Written by the sync, not by hand, so it is excluded from the formatter in
// .oxfmtrc.json --- otherwise every sync leaves the tree unformatted and the
// next push fails its format check, which is exactly what it did once.
// Only rewrite when something actually changed: an unchanged catalogue that
// rewrites itself every run produces a commit, a rebuild and a redeploy for
// nothing.
const next = `${JSON.stringify(entries, null, 2)}\n`;
const current = await readFile(outputPath, "utf8").catch(() => "");
const changed = next !== current;
if (changed) await writeFile(outputPath, next);

const reused = fetched.filter((r) => r.reused).length;
console.log(
  `${entries.length} course${entries.length === 1 ? "" : "s"} (${reused} unchanged, ${fetched.length - reused} refetched); catalogue ${changed ? "updated" : "unchanged"}.`,
);
for (const { apiUrl, reason } of rejected) console.log(`  rejected:    ${apiUrl} -> ${reason}`);
