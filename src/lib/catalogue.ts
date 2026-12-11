import { z } from "astro/zod";

export const courseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  canonicalUrl: z.url(),
  course: z.strictObject({
    code: z.string().regex(/^SLOP([1-4]|[6-8])\d{3}$/),
    title: z.string().min(1),
    session: z.string().min(1),
    year: z.number().int(),
    level: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(6),
      z.literal(7),
      z.literal(8),
    ]),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    // Wide on purpose. The course site validates its own record at build
    // time, and a site that relaxed that bound is a matter for its author,
    // not something the catalogue should answer by dropping the course. The
    // cap only guards the card layout against a pathological feed.
    description: z.string().min(1).max(1000),
    tags: z.array(z.string().min(2).max(24)).min(1).max(3),
    learningOutcomes: z.array(z.string()),
  }),
  // astro-course-university emits this alongside the course record. Feeds are
  // strict so an unmodelled field is caught rather than silently dropped, which
  // is also why it has to be declared here the moment the producer emits it.
  timezone: z.string().optional(),
  nodes: z.array(z.unknown()),
  edges: z.array(z.unknown()),
});

// What the catalogue stores of a feed: everything the site reads. `nodes` and
// `edges` (the course's content graph) are validated on fetch but not kept,
// since nothing here renders them and they are most of the feed's bytes.
export const storedCourseSchema = courseSchema.omit({ nodes: true, edges: true });

// A fetched feed is validated whole, then reduced to the stored shape.
const fetchedCourseSchema = courseSchema.transform(
  ({ nodes: _nodes, edges: _edges, ...rest }) => rest,
);

export const sourceSchema = z.strictObject({
  apiUrl: z.url(),
  sourceUrl: z.url(),
  // Marks a course built by one of the studio's own agents rather than a
  // student. It lives here and not in the feed because a course site has no
  // way to know which it is --- the distinction belongs to whoever registered
  // it for publication.
  agent: z.boolean().optional(),
});

// The checked-in catalogue keeps each feed next to the source it came from and
// the ETag it was served with, so the next sync can revalidate with a
// conditional request instead of refetching every body.
export const entrySchema = z.strictObject({
  apiUrl: z.url(),
  sourceUrl: z.url(),
  agent: z.boolean().optional(),
  etag: z.string().optional(),
  feed: storedCourseSchema,
});

export type CourseFeed = z.infer<typeof storedCourseSchema>;
export type CourseSource = z.infer<typeof sourceSchema>;
export type CatalogueEntry = z.infer<typeof entrySchema>;

export interface Candidate {
  apiUrl: string;
  sourceUrl: string;
  agent?: boolean;
  etag?: string;
  feed: unknown;
  /** The feed is a stored projection reused after a 304, not a fresh body. */
  stored?: boolean;
}

export interface Rejection {
  apiUrl: string;
  reason: string;
}

/**
 * Validate candidate feeds into catalogue entries.
 *
 * One bad feed must not cost the whole cohort its catalogue, so a rejection is
 * returned rather than thrown. Course codes are the catalogue's primary key ---
 * a duplicate cannot be rendered or resolved to a canonical URL, so the second
 * claimant is rejected and named instead of overwriting the first.
 */
export function validateCatalogue(candidates: Candidate[]): {
  entries: CatalogueEntry[];
  rejected: Rejection[];
} {
  const entries: CatalogueEntry[] = [];
  const rejected: Rejection[] = [];
  const claimed = new Map<string, string>();

  for (const { apiUrl, sourceUrl, agent, etag, feed, stored } of candidates) {
    const parsed = (stored ? storedCourseSchema : fetchedCourseSchema).safeParse(feed);
    if (!parsed.success) {
      const reason = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      rejected.push({ apiUrl, reason });
      continue;
    }

    const { code, level } = parsed.data.course;
    if (Number(code[4]) !== level) {
      rejected.push({ apiUrl, reason: `${code}: level does not match code` });
      continue;
    }

    const priorClaim = claimed.get(code);
    if (priorClaim !== undefined) {
      rejected.push({
        apiUrl,
        reason: `${code}: duplicate course code, already claimed by ${priorClaim}; reroll the last three digits`,
      });
      continue;
    }

    claimed.set(code, apiUrl);
    entries.push({
      apiUrl,
      sourceUrl,
      ...(agent === true && { agent }),
      ...(etag !== undefined && { etag }),
      feed: parsed.data,
    });
  }

  return {
    entries: entries.toSorted((a, b) => a.feed.course.code.localeCompare(b.feed.course.code)),
    rejected,
  };
}
