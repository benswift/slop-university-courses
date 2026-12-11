/** The `og:image` URL of an HTML page, whichever order its meta attributes come in. */
export function ogImage(html: string): string | undefined {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/\bproperty=["']og:image["']/i.test(tag)) continue;
    const content = /\bcontent=["']([^"']+)["']/i.exec(tag)?.[1];
    if (content) return content;
  }
  return undefined;
}
