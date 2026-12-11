import { describe, expect, it } from "vitest";
import { ogImage } from "./og-image";

describe("ogImage", () => {
  it("reads property before content", () => {
    expect(ogImage('<meta property="og:image" content="https://x.test/a.jpg">')).toBe(
      "https://x.test/a.jpg",
    );
  });

  it("reads content before property", () => {
    expect(ogImage("<meta content='https://x.test/b.jpg' property='og:image' />")).toBe(
      "https://x.test/b.jpg",
    );
  });

  it("ignores og:image sub-properties and other tags", () => {
    const html = `<meta property="og:image:width" content="1200"><meta name="x" content="y">
      <meta property="og:image" content="https://x.test/c.jpg">`;
    expect(ogImage(html)).toBe("https://x.test/c.jpg");
  });

  it("returns undefined when there is none", () => {
    expect(ogImage('<meta property="og:title" content="t">')).toBeUndefined();
  });
});
