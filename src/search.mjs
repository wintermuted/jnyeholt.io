// Writes what crawlers read: robots.txt and sitemap.xml. Both follow corpo's search standard:
// https://github.com/wintermuted/corpo/blob/main/search/STANDARD.md
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/**
 * Renders robots.txt. Every crawler may read every page, for search results and for AI answers. It
 * says nothing about AI training, which neither grants nor refuses permission (corpo ADR 0010).
 */
export function renderRobots(siteUrl) {
  return `User-agent: *
Content-Signal: search=yes, ai-input=yes
Allow: /

Sitemap: ${siteUrl}sitemap.xml
`;
}

/**
 * The address the Worker serves a built page at, with `html_handling: auto-trailing-slash`:
 * index.html is its folder, and any other page drops its .html.
 */
function pageUrl(file, siteUrl) {
  return siteUrl + file.replaceAll("\\", "/").replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "");
}

/**
 * Finds the built pages a search engine may index: every HTML file in `outDir` except those marked
 * noindex, such as 404.html, and those whose canonical URL is another page. Throws when a page has
 * neither, so a new page can't be left out by accident.
 * @returns {Array<{file: string, url: string}>}
 */
export function indexablePages(outDir, siteUrl) {
  const pages = [];
  const files = readdirSync(outDir, { recursive: true }).filter((file) => file.endsWith(".html"));
  for (const file of files.sort()) {
    const html = readFileSync(join(outDir, file), "utf8");
    if (/<meta name="robots" content="[^"]*\bnoindex\b/.test(html)) continue;
    const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    if (!canonical) throw new Error(`${file} needs a canonical URL, or noindex to keep it out of the sitemap.`);
    const url = pageUrl(file, siteUrl);
    if (canonical === url) pages.push({ file, url });
  }
  return pages;
}

/**
 * When any of `files` last changed, from Git, or undefined when Git can't say. A shallow clone, such
 * as actions/checkout's default, can't: it dates every file to the newest commit.
 */
export function lastChange(files) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    if (git("rev-parse", "--is-shallow-repository") !== "false") return undefined;
    return git("log", "-1", "--format=%cI", "--", ...files) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Renders sitemap.xml. A page without a known `lastmod` has none, because search engines stop
 * trusting dates that are wrong.
 * @param {Array<{url: string, lastmod?: string}>} pages
 */
export function renderSitemap(pages) {
  const entries = pages.map(({ url, lastmod }) => {
    const date = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : "";
    return `  <url>\n    <loc>${url.replaceAll("&", "&amp;")}</loc>${date}\n  </url>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("")}</urlset>
`;
}
