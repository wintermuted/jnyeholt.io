// Checks the built site, the app data and the Worker's configuration. Run with `npm test`.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { after, before, test } from "node:test";
import { build, darkTokens, loadApps, loadCopy, message, publishedApps, renderIndex, validateApps } from "../src/build.mjs";
import { indexablePages } from "../src/search.mjs";

const root = resolve(import.meta.dirname, "..");
const apps = loadApps();
let dist;

before(() => {
  dist = build({ outDir: mkdtempSync(join(tmpdir(), "jnyeholt-io-")), siteUrl: "https://jnyeholt.io/" });
});
after(() => rmSync(dist, { recursive: true, force: true }));

const read = (file) => readFileSync(join(dist, file), "utf8");

/** Every href and src in some HTML, with &amp; decoded. */
const links = (html) => [...html.matchAll(/\s(?:href|src)="([^"]*)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));

/** Every href in some HTML: the links, without images and stylesheets' sources. */
const hrefs = (html) => [...html.matchAll(/<a\s[^>]*href="([^"]*)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));

/** The <li> that index.html renders for an app, or undefined. */
function card(html, id) {
  return html.match(new RegExp(`<li [^>]*data-app="${id}"[^>]*>[\\s\\S]*?</li>`))?.[0];
}

function filesIn(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

/** Parses wrangler.jsonc, whose comments are on lines of their own and which has trailing commas. */
function readWranglerConfig() {
  const text = readFileSync(join(root, "wrangler.jsonc"), "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n")
    .replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(text);
}

test("the data has one entry for each app in the hosting Epic", () => {
  assert.deepEqual(
    apps.map((app) => app.id).sort(),
    [
      "game-of-life",
      "icon-builder",
      "inventory",
      "litrpg-cyoa",
      "overworld",
      "pixel-art-builder",
      "sub-killer",
      "wintermuted-ui",
    ],
  );
});

test("nothing links to wintermuted.github.io, which Safe Browsing flags", () => {
  const checked = [dist, join(root, "data"), join(root, "src"), join(root, "public")].flatMap(filesIn);
  for (const file of checked) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /wintermuted\.github\.io/i, relative(root, file));
  }
});

test("every link on both pages uses https or starts at the root", () => {
  for (const file of ["index.html", "404.html"]) {
    for (const link of links(read(file))) {
      assert.match(link, /^(https:\/\/|\/(?!\/))/, `${file}: ${link}`);
    }
  }
});

test("each live app links to its jnyeholt.io address", () => {
  const html = read("index.html");
  const live = apps.filter((app) => app.live);
  assert.ok(live.length > 0);
  for (const app of live) {
    const item = card(html, app.id);
    assert.ok(item, `${app.id} isn't listed`);
    const [href, ...others] = hrefs(item);
    assert.deepEqual(others, app.public ? [`https://github.com/wintermuted/${app.id}`] : [], app.id);
    assert.equal(item.includes(`aria-label="${app.name} on GitHub"`), app.public, app.id);
    const url = new URL(href);
    assert.equal(url.protocol, "https:", href);
    assert.equal(url.host, `${app.subdomain ?? app.id}.jnyeholt.io`, href);
    assert.equal(url.username + url.password, "", href);
    assert.equal(url.href, href, href);
    assert.match(item, new RegExp(`>${app.name}</a>`));
    assert.doesNotMatch(item, /Moving/);
  }
  // Every jnyeholt.io subdomain the page links to belongs to a live app.
  for (const href of hrefs(html).filter((link) => /^https:\/\/[^/]+\.jnyeholt\.io\//.test(link))) {
    const app = apps.find((candidate) => new URL(href).host === `${candidate.subdomain ?? candidate.id}.jnyeholt.io`);
    assert.ok(app?.live, `${href} isn't a live app's address`);
  }
});

test("only Go By Transit has its own subdomain, as corpo ADR 0009 decides", () => {
  assert.deepEqual(
    apps.filter((app) => app.subdomain !== undefined).map((app) => [app.id, app.subdomain]),
    [["overworld", "go-by-transit"]],
  );
  const marked = apps.map((app) => (app.id === "overworld" ? { ...app, live: true } : app));
  const page = renderIndex(validateApps(marked), loadCopy());
  const item = card(page, "overworld");
  assert.deepEqual(hrefs(item), ["https://go-by-transit.jnyeholt.io/", "https://github.com/wintermuted/overworld"]);
  assert.match(item, /<p class="app-address" translate="no">go-by-transit\.jnyeholt\.io<\/p>/);
  assert.ok(!page.includes("overworld.jnyeholt.io"));
});

test("marking an app live links it to its address, with its path", () => {
  const marked = apps.map((app) => (app.id === "wintermuted-ui" ? { ...app, live: true } : app));
  const item = card(renderIndex(validateApps(marked), loadCopy()), "wintermuted-ui");
  assert.deepEqual(hrefs(item), ["https://wintermuted-ui.jnyeholt.io/showcase/", "https://github.com/wintermuted/wintermuted-ui"]);
  assert.match(item, /data-status="live"/);
});

test("a public app that hasn't moved links to its repository and says it's moving", () => {
  const moving = apps.map((app) => (app.id === "pixel-art-builder" ? { ...app, live: false } : app));
  const page = renderIndex(validateApps(moving), loadCopy());
  const item = card(page, "pixel-art-builder");
  assert.ok(item, "pixel-art-builder isn't listed");
  assert.deepEqual(hrefs(item), ["https://github.com/wintermuted/pixel-art-builder"]);
  assert.match(item, /<span class="badge">Moving<\/span>/);
  assert.match(page, /Apps marked Moving are on their way/);
});

test("once every app has moved, the page has no Moving badge or note", () => {
  assert.ok(apps.every((app) => app.live));
  assert.doesNotMatch(read("index.html"), /Moving/);
});

test("a private app is listed only once it's live, and never links to its repository", () => {
  const html = read("index.html");
  const hidden = apps.map((app) => (app.id === "sub-killer" ? { ...app, live: false } : app));
  const page = renderIndex(validateApps(hidden), loadCopy());
  for (const app of apps.filter((candidate) => !candidate.public)) {
    assert.ok(!html.includes(`github.com/wintermuted/${app.id}`), app.id);
    assert.equal(Boolean(card(html, app.id)), app.live, app.id);
    assert.equal(card(page, app.id), app.id === "sub-killer" ? undefined : card(html, app.id), app.id);
  }
  assert.ok(!page.includes("sub-killer") && !page.includes("Sub Killer"));
});

test("apps.json and both pages' switchers list every live app, and no other", () => {
  const live = apps.filter((app) => app.live);
  const published = JSON.parse(read("apps.json"));
  assert.deepEqual(published.map((app) => app.id), live.map((app) => app.id));
  assert.equal(published.find((app) => app.id === "overworld").url, "https://go-by-transit.jnyeholt.io/");
  for (const file of ["index.html", "404.html"]) {
    const switcher = read(file).match(/<nav class="app-switcher"[\s\S]*?<\/nav>/)[0];
    assert.deepEqual(hrefs(switcher), published.map((app) => app.url), file);
    assert.equal(switcher.match(/class="app-icon/g).length, live.length, file);
  }
  for (const [index, { icon }] of published.entries()) {
    const [, data] = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/]+=*)$/.exec(icon);
    const svg = Buffer.from(data, "base64").toString();
    assert.match(svg, /^<svg[\s\S]*<\/svg>$/, live[index].id);
    assert.doesNotMatch(svg, /currentColor/, live[index].id);
  }
  const hidden = apps.map((app) => (app.id === "sub-killer" ? { ...app, live: false } : app));
  assert.ok(!publishedApps(hidden).some((app) => app.id === "sub-killer"));
});

test("the app data is checked before the page is built", () => {
  const app = { id: "example", name: "Example", icon: "lucide:globe", description: "An example.", public: true, live: true };
  assert.doesNotThrow(() => validateApps([app]));
  assert.throws(() => validateApps([{ ...app, id: "mail" }]), /isn't an app's address/);
  assert.throws(() => validateApps([{ ...app, id: "Example.com" }]), /"id" must be/);
  assert.throws(() => validateApps([{ ...app, path: "//example.com/" }]), /"path" must start/);
  assert.throws(() => validateApps([{ ...app, url: "https://example.com/" }]), /unknown field "url"/);
  assert.throws(() => validateApps([{ ...app, description: "" }]), /"description" must be/);
  assert.doesNotThrow(() => validateApps([{ ...app, description: "", public: false, live: false }]));
  assert.throws(() => validateApps([{ ...app, icon: undefined }]), /"icon" must be/);
  assert.throws(() => validateApps([{ ...app, icon: "/icons/example.svg" }]), /"icon" must be/);
  assert.throws(() => validateApps([{ ...app, icon: "icons/no-such-icon.svg" }]), /there's no public.icons.no-such-icon\.svg/);
  assert.throws(() => validateApps([{ ...app, icon: "lucide:no-such-icon" }]), /there's no src.lucide.no-such-icon\.svg/);
  assert.throws(() => validateApps([app, app]), /listed twice/);
  assert.doesNotThrow(() => validateApps([{ ...app, subdomain: "example-app" }]));
  assert.throws(() => validateApps([{ ...app, subdomain: "mail" }]), /mail\.jnyeholt\.io isn't an app's address/);
  assert.throws(() => validateApps([{ ...app, subdomain: "www" }]), /isn't an app's address/);
  assert.throws(() => validateApps([{ ...app, subdomain: "example.com" }]), /"subdomain" must be/);
  assert.throws(() => validateApps([{ ...app, subdomain: "example" }]), /leave out "subdomain"/);
  assert.throws(
    () => validateApps([app, { ...app, id: "other", subdomain: "example" }]),
    /another app already uses example\.jnyeholt\.io/,
  );
});

test("messages escape their text and fill in values and links", () => {
  assert.equal(
    message("<a>Tom & Jerry</a> by {{name}}", { values: { name: "<bdi>X</bdi>" }, tags: { a: (text) => `<b>${text}</b>` } }),
    "<b>Tom &amp; Jerry</b> by <bdi>X</bdi>",
  );
  assert.throws(() => message("<b>bold</b>"), /No markup for <b>/);
  assert.throws(() => message("{{missing}}"), /No value for \{\{missing\}\}/);
});

test("each listed app shows its icon, as the blog's project list does", () => {
  const html = read("index.html");
  for (const app of apps.filter((candidate) => candidate.public || candidate.live)) {
    const item = card(html, app.id);
    if (app.icon.startsWith("icons/")) {
      assert.match(item, new RegExp(`<img class="app-icon" src="/${app.icon}" alt="" width="48" height="48"`), app.id);
      assert.deepEqual(readFileSync(join(dist, app.icon)), readFileSync(join(root, "public", app.icon)), app.id);
    } else {
      assert.match(item, /<span class="app-icon app-icon-symbol"><svg aria-hidden="true" focusable="false" /, app.id);
      assert.match(item, /stroke="currentColor"/, app.id);
    }
  }
});

test("the icons have no scripts or outside references", () => {
  const files = [...filesIn(join(root, "public")), ...filesIn(join(root, "src", "lucide")), ...filesIn(join(root, "src", "octicons"))].filter((file) => file.endsWith(".svg"));
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /<script|<foreignObject|\bon\w+=|href=|url\((?!#)|@import/i, relative(root, file));
  }
});

test("the 404 page says the page wasn't found, with links and assets that start at the root", () => {
  const html = read("404.html");
  assert.match(html, /<h1>Page not found<\/h1>/);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.ok(links(html).includes("/"));
  assert.ok(links(html).includes("/styles.css"));
});

test("both pages declare English, left to right", () => {
  for (const file of ["index.html", "404.html"]) {
    assert.match(read(file), /<html lang="en" dir="ltr">/, file);
  }
});

test("styles.css follows the system's dark setting with the theme's own dark tokens", () => {
  const require = createRequire(join(root, "package.json"));
  const tokens = readFileSync(require.resolve("@wintermuted/ui-theme/styles/tokens.css"), "utf8");
  const css = read("styles.css");
  const darkBlock = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
  assert.ok(darkBlock.includes(darkTokens(tokens)));
  assert.match(darkTokens(tokens), /--wm-color-bg:/);
});

test("_headers keeps the template's rules, with HSTS for this host only, and lets any origin read apps.json", () => {
  const text = read("_headers");
  const rules = text.split(/\r?\n/).filter((line) => line.trim() !== "" && !line.startsWith("#"));
  assert.deepEqual(rules, [
    "/*",
    "  Strict-Transport-Security: max-age=31536000",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  X-Frame-Options: SAMEORIGIN",
    "  Content-Security-Policy: frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "/apps.json",
    "  Access-Control-Allow-Origin: *",
    "https://:version.:subdomain.workers.dev/*",
    "  X-Robots-Tag: noindex",
  ]);
});

test("robots.txt lets every crawler in, with the standard's content signals, and names the sitemap", () => {
  assert.deepEqual(
    read("robots.txt").split("\n").filter((line) => line !== ""),
    [
      "User-agent: *",
      "Content-Signal: search=yes, ai-input=yes",
      "Allow: /",
      "Sitemap: https://jnyeholt.io/sitemap.xml",
    ],
  );
});

test("the sitemap lists the homepage and nothing else, with the date it last changed", () => {
  const xml = read("sitemap.xml");
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual(
    [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]),
    ["https://jnyeholt.io/"],
  );
  // A shallow clone leaves the date out. In CI, that means the build job's checkout lost its fetch-depth.
  const [, lastmod] = xml.match(/<lastmod>(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d))<\/lastmod>/) ?? [];
  assert.ok(lastmod, "the sitemap needs a lastmod, which takes the full Git history");
  assert.ok(Date.parse(lastmod) <= Date.now(), lastmod);
});

test("the sitemap leaves out noindex pages and copies, and a page must say which it is", () => {
  const site = mkdtempSync(join(tmpdir(), "jnyeholt-io-pages-"));
  const page = (file, head) => writeFileSync(join(site, file), `<!doctype html><head>${head}</head>`);
  const canonical = (url) => `<link rel="canonical" href="${url}" />`;
  try {
    mkdirSync(join(site, "docs"));
    page("index.html", canonical("https://jnyeholt.io/"));
    page("about.html", canonical("https://jnyeholt.io/about"));
    page("docs/index.html", canonical("https://jnyeholt.io/docs/"));
    page("copy.html", canonical("https://jnyeholt.io/about"));
    page("404.html", '<meta name="robots" content="noindex" />');
    assert.deepEqual(
      indexablePages(site, "https://jnyeholt.io/").map(({ url }) => url),
      ["https://jnyeholt.io/about", "https://jnyeholt.io/docs/", "https://jnyeholt.io/"],
    );
    page("new.html", "");
    assert.throws(() => indexablePages(site, "https://jnyeholt.io/"), /new\.html needs a canonical URL, or noindex/);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test("wrangler.jsonc serves dist from the jnyeholt-io Worker at the apex only", () => {
  const config = readWranglerConfig();
  assert.equal(config.name, "jnyeholt-io");
  assert.deepEqual(config.assets, {
    directory: "./dist",
    not_found_handling: "404-page",
    html_handling: "auto-trailing-slash",
  });
  assert.deepEqual(config.routes, [{ pattern: "jnyeholt.io", custom_domain: true }]);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, true);
  assert.deepEqual(config.previews, {});
  assert.equal(config.main, undefined);
  assert.equal(config.build, undefined);
});

test("CI's browser job runs in the Playwright image for the lockfile's version", () => {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const version = lock.packages["node_modules/playwright"].version;
  const workflow = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
  const images = [...workflow.matchAll(/mcr\.microsoft\.com\/playwright:v([\d.]+)-noble/g)].map((match) => match[1]);
  assert.ok(images.length > 0);
  assert.deepEqual([...new Set(images)], [version]);
});
