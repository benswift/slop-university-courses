# Slop University course catalogue

The "programs and courses" register at
[courses.slop.university](https://courses.slop.university), built from the
versioned `/api/index.json` that every published SlopU course site emits.

`src/data/sources.json` is the publication registry (`apiUrl`, `sourceUrl`).
`pnpm catalogue:sync` refreshes the checked-in catalogue, then the normal
typecheck/test/lint/format/build suite runs over the result.

## Working on it

```sh
mise exec -- pnpm install
mise exec -- pnpm dev
mise exec -- pnpm catalogue:sync   # fetch the feeds, then capture the course cards

# what CI checks
mise exec -- pnpm typecheck
mise exec -- pnpm lint
mise exec -- pnpm format:check
mise exec -- pnpm test
mise exec -- pnpm build
```

## How the sync behaves

Each course's feed is validated separately, because course authors can edit the
schema in their own repos. A malformed feed, a relaxed field bound or a
duplicate `SLOPxxxx` code drops that one course and is reported with a reason.

If a feed can't be fetched (a timeout, network error, 5xx or non-JSON body), the
sync tries up to three times. If it still fails, the sync exits non-zero, naming
the host and the reason, and writes nothing. The committed catalogue (and so the
live site) keeps that host's courses until the host is back. A 4xx is reported
without retries.

Each entry keeps the ETag it was served with, so a sync revalidates with a
conditional request and reuses the body on a 304. If nothing changed, the
catalogue file isn't written, so there's no commit, rebuild or deploy.

Feeds have a `schemaVersion`, and `astro-course-university` defines their shape.
A field added there must be declared here too, or the strict parse rejects every
feed.

## The program builder

`/program/` assembles the courses a visitor has hearted into a program, checks
it against the award rules, and hands back a shareable link.

The rules are data in `src/lib/program.ts`: an undergraduate program is two
courses at each of levels 1-4, a masters two at each of 6 and 8. Level 7 is
legal in the feed schema but has no courses, and counts toward neither.

A selection travels in the URL as `?p=1007.1039.1101` --- the codes with the
redundant `SLOP` dropped --- alongside an optional `?n=` naming the program.
Both pages read an incoming `?p=`: the builder offers to save it, the register
previews it. Neither writes to `localStorage` until the visitor asks, so opening
someone else's link never overwrites your own program.

Anyone can put any name in a link, so `sanitiseName` strips control, bidi and
zero-width characters and caps the length, and the pages only ever render it
through `textContent`, an input `value` or `URLSearchParams`.

## Canonical URLs

`https://courses.slop.university/SLOPxxxx/` is each course's canonical URL, and
published course sites emit it in their feed. The page there redirects to the
course's own site; `src/pages/[code].astro` builds one per course. Serving the
complete course sites at those paths would need an origin mirror or reverse
proxy.

## Licence

The code is [MIT](LICENSE) licensed. The site's content is under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
