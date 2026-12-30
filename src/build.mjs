// Builds the homepage into dist/: index.html and 404.html from the app data and the English copy,
// styles.css from Wintermuted UI's theme and src/styles.css, apps.json for the other apps' switchers,
// robots.txt and sitemap.xml for crawlers, and everything in public/ unchanged.
// The page needs no JavaScript. Run it with `npm run build`.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { indexablePages, lastChange, renderRobots, renderSitemap } from "./search.mjs";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(join(root, "package.json"));

/** The homepage's address, which the canonical and og:url tags use. */
export const SITE_URL = "https://jnyeholt.io/";

/** The domain each app moves to, at https://<app id>.jnyeholt.io/. */
export const APP_DOMAIN = "jnyeholt.io";

const GITHUB = "https://github.com/wintermuted";
const REPOSITORY = `${GITHUB}/jnyeholt.io`;
const ISSUES = `${REPOSITORY}/issues`;

/** The theme's stylesheets the page uses, in the order the theme loads them. */
const THEME_FILES = [
  "styles/tokens.css",
  "styles/base.css",
  "styles/components/badge.css",
  "styles/components/card.css",
];

/** The files each indexable page's content comes from. The newest change to one is the page's lastmod. */
const PAGE_SOURCES = {
  "index.html": ["data/apps.json", "src/en.json", "src/build.mjs"],
};

const APP_FIELDS = new Set(["id", "name", "icon", "description", "public", "live", "path", "subdomain"]);

/**
 * Where an app's `icon` points: an SVG mark in public/icons/, served at /icons/<file>, or a Lucide
 * icon in src/lucide/, which the page inlines. Returns undefined for anything else.
 */
export function iconSource(icon) {
  const mark = /^icons\/([a-z0-9]+(?:-[a-z0-9]+)*\.svg)$/.exec(icon ?? "");
  if (mark) return { kind: "mark", file: join(root, "public", "icons", mark[1]), url: `/${icon}` };
  const symbol = /^lucide:([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(icon ?? "");
  if (symbol) return { kind: "lucide", file: join(root, "src", "lucide", `${symbol[1]}.svg`) };
  return undefined;
}

/**
 * Checks the app data and returns it. Throws on the first problem, naming the app.
 * @param {unknown} apps The parsed contents of data/apps.json.
 * @returns {Array<{id: string, name: string, icon: string, description: string, public: boolean, live: boolean, path?: string, subdomain?: string}>}
 */
export function validateApps(apps) {
  if (!Array.isArray(apps)) throw new Error("data/apps.json must be an array of apps.");
  const ids = new Set();
  const hosts = new Set();
  for (const app of apps) {
    const where = `data/apps.json, ${app?.id ?? "an app without an id"}`;
    for (const key of Object.keys(app ?? {})) {
      if (!APP_FIELDS.has(key)) throw new Error(`${where}: unknown field "${key}".`);
    }
    if (typeof app.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(app.id)) {
      throw new Error(`${where}: "id" must be the repository's name in lowercase, such as "icon-builder".`);
    }
    if (app.subdomain !== undefined) {
      if (typeof app.subdomain !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(app.subdomain)) {
        throw new Error(`${where}: "subdomain" must be a lowercase name, such as "go-by-transit".`);
      }
      if (app.subdomain === app.id) throw new Error(`${where}: leave out "subdomain" when it's the same as "id".`);
    }
    const host = appHost(app);
    if (host === `mail.${APP_DOMAIN}` || host === `www.${APP_DOMAIN}`) {
      throw new Error(`${where}: ${host} isn't an app's address.`);
    }
    if (ids.has(app.id)) throw new Error(`${where}: the id is listed twice.`);
    ids.add(app.id);
    if (hosts.has(host)) throw new Error(`${where}: another app already uses ${host}.`);
    hosts.add(host);
    if (typeof app.name !== "string" || app.name.trim() === "") {
      throw new Error(`${where}: "name" must be the app's own name, from its page title or manifest.`);
    }
    const icon = iconSource(app.icon);
    if (!icon) {
      throw new Error(`${where}: "icon" must be "icons/<file>.svg", a mark in public/icons/, or "lucide:<name>".`);
    }
    if (!existsSync(icon.file)) throw new Error(`${where}: there's no ${relative(root, icon.file)} for "icon".`);
    if (typeof app.description !== "string") throw new Error(`${where}: "description" must be a string.`);
    if (typeof app.public !== "boolean") throw new Error(`${where}: "public" must be true or false.`);
    if (typeof app.live !== "boolean") throw new Error(`${where}: "live" must be true or false.`);
    if (app.path !== undefined && (typeof app.path !== "string" || !/^\/(?!\/)/.test(app.path))) {
      throw new Error(`${where}: "path" must start with one "/", such as "/showcase/".`);
    }
    if (isShown(app) && app.description.trim() === "") {
      throw new Error(`${where}: "description" must be the repository's one-line description on GitHub.`);
    }
  }
  return apps;
}

/** Reads and checks data/apps.json. */
export function loadApps(file = join(root, "data", "apps.json")) {
  return validateApps(JSON.parse(readFileSync(file, "utf8")));
}

/** Reads the page's English copy. */
export function loadCopy(file = join(root, "src", "en.json")) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Whether the page lists an app: every live app, and every public one that hasn't moved yet. */
export function isShown(app) {
  return app.live || app.public;
}

/**
 * The app's host on jnyeholt.io: its id as the subdomain, such as icon-builder.jnyeholt.io, unless
 * its `subdomain` says otherwise, as Go By Transit's does (corpo ADR 0009).
 */
export function appHost(app) {
  return `${app.subdomain ?? app.id}.${APP_DOMAIN}`;
}

/** The app's address on jnyeholt.io, such as https://icon-builder.jnyeholt.io/. */
export function appAddress(app) {
  return `https://${appHost(app)}${app.path ?? "/"}`;
}

/** The app's repository on GitHub. */
export function repositoryAddress(app) {
  return `${GITHUB}/${app.id}`;
}

/** Escapes text for HTML content and attribute values. */
export function escapeHtml(text) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(text).replace(/[&<>"']/g, (character) => entities[character]);
}

/**
 * Turns a message from the copy into HTML. Each `<tag>text</tag>` becomes the markup `tags[tag]`
 * returns for its escaped text, and each `{{name}}` becomes `values[name]`, which is already HTML.
 * Everything else is escaped.
 */
export function message(text, { values = {}, tags = {} } = {}) {
  let html = "";
  let last = 0;
  for (const match of text.matchAll(/<(\w+)>(.*?)<\/\1>/g)) {
    const render = tags[match[1]];
    if (!render) throw new Error(`No markup for <${match[1]}> in "${text}".`);
    html += escapeHtml(text.slice(last, match.index)) + render(escapeHtml(match[2]));
    last = match.index + match[0].length;
  }
  html += escapeHtml(text.slice(last));
  return html.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`No value for {{${name}}} in "${text}".`);
    return values[name];
  });
}

/** Returns a function that wraps text in a link to `href`. */
function link(href, attributes = "") {
  return (text) => `<a href="${escapeHtml(href)}"${attributes}>${text}</a>`;
}

/** A product name inside a message: isolated, so its direction can't mix with the message's, and never translated. */
function productName(name) {
  return `<bdi translate="no">${escapeHtml(name)}</bdi>`;
}

/** A gray with at least 3:1 contrast on the theme's light and dark surfaces. */
const SYMBOL_COLOR = "#7a7a7a";

/**
 * The app's icon as a data URL, so another app can show it without a request to this site. An image
 * can't follow the page's text color, so a Lucide icon gets a gray that suits both themes.
 */
function embeddedIcon(app) {
  const icon = iconSource(app.icon);
  const svg = readFileSync(icon.file, "utf8").replace(/\r\n/g, "\n").trim();
  const image = icon.kind === "lucide" ? svg.replaceAll("currentColor", SYMBOL_COLOR) : svg;
  return `data:image/svg+xml;base64,${Buffer.from(image).toString("base64")}`;
}

/** The live apps, as /apps.json publishes them for the app switcher in every app's footer. */
export function publishedApps(apps) {
  return apps
    .filter((app) => app.live)
    .map((app) => ({ id: app.id, name: app.name, url: appAddress(app), icon: embeddedIcon(app) }));
}

/** The footer's app switcher: a button that opens a list of every live app above it, without a script. */
function appSwitcher(apps, copy) {
  const items = apps
    .filter((app) => app.live)
    .map(
      (app) =>
        `          <li><a href="${escapeHtml(appAddress(app))}">${appIcon(app, 24)}<span translate="no">${escapeHtml(app.name)}</span></a></li>`,
    )
    .join("\n");
  return `<button class="app-switcher-button" type="button" popovertarget="app-switcher">${escapeHtml(copy.footer.apps)}</button>
      <nav class="app-switcher" id="app-switcher" popover aria-label="${escapeHtml(copy.footer.apps)}">
        <ul role="list">
${items}
        </ul>
      </nav>`;
}

function page({ title, head, main, apps, copy }) {
  return `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
${head}
    <meta name="color-scheme" content="light dark" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <header class="site-header">
      <a class="site-brand" href="/"><img src="/favicon.svg" alt="" width="32" height="32" /><span translate="no">${escapeHtml(copy.site.name)}</span></a>
    </header>
${main}
    <footer class="site-footer">
      ${appSwitcher(apps, copy)}
      <p>${message(copy.footer.source, { tags: { repository: link(REPOSITORY) } })}</p>
      <p>${message(copy.footer.report, { tags: { issues: link(ISSUES) } })}</p>
    </footer>
  </body>
</html>
`;
}

/**
 * The app's icon, as the blog's project list shows it: its mark as an image, `size` pixels square,
 * or else a Lucide icon in a bordered tile. The icon is decorative, because the app's name is next to it.
 * Lucide icons are inlined, so their `currentColor` strokes follow the theme.
 */
function appIcon(app, size = 48) {
  const icon = iconSource(app.icon);
  if (icon.kind === "mark") {
    return `<img class="app-icon" src="${escapeHtml(icon.url)}" alt="" width="${size}" height="${size}" decoding="async" />`;
  }
  return `<span class="app-icon app-icon-symbol">${inlineIcon(icon.file)}</span>`;
}

/** An SVG file's markup, for an icon that's decorative or that its link's own name describes. */
function inlineIcon(file) {
  return readFileSync(file, "utf8")
    .trim()
    .replace(/^<svg\b/, '<svg aria-hidden="true" focusable="false"')
    .replace(/\s*\n\s*/g, " ");
}

/** An icon button that links to the app's repository, or nothing for an app whose repository is private. */
function repositoryButton(app, copy) {
  if (!app.public) return "";
  const label = message(copy.apps.onGitHub, { values: { name: escapeHtml(app.name) } });
  const mark = inlineIcon(join(root, "src", "octicons", "mark-github.svg"));
  return `
              <a class="app-repository" href="${escapeHtml(repositoryAddress(app))}" aria-label="${label}">${mark}</a>`;
}

function liveCard(app, copy) {
  const address = appAddress(app);
  const shown = `${appHost(app)}${app.path && app.path !== "/" ? app.path : ""}`;
  return `          <li class="card app" data-app="${escapeHtml(app.id)}" data-status="live">
            <div class="app-heading">
              ${appIcon(app)}
              <div class="app-title">
                <h2 class="app-name"><a href="${escapeHtml(address)}" translate="no">${escapeHtml(app.name)}</a></h2>
              </div>
            </div>
            <p>${escapeHtml(app.description)}</p>
            <div class="app-footer">
              <p class="app-address" translate="no">${escapeHtml(shown)}</p>${repositoryButton(app, copy)}
            </div>
          </li>`;
}

function movingCard(app, copy) {
  const name = productName(app.name);
  return `          <li class="card app" data-app="${escapeHtml(app.id)}" data-status="moving">
            <div class="app-heading">
              ${appIcon(app)}
              <div class="app-title">
                <h2 class="app-name" translate="no">${escapeHtml(app.name)}</h2>
                <span class="badge">${escapeHtml(copy.apps.moving)}</span>
              </div>
            </div>
            <p>${escapeHtml(app.description)}</p>
            <p class="app-link">${link(repositoryAddress(app))(message(copy.apps.onGitHub, { values: { name } }))}</p>
          </li>`;
}

/** Renders index.html: every live app, then every app that's moving. */
export function renderIndex(apps, copy, siteUrl = SITE_URL) {
  const shown = apps.filter(isShown);
  const live = shown.filter((app) => app.live);
  const moving = shown.filter((app) => !app.live);
  const cards = [...live.map((app) => liveCard(app, copy)), ...moving.map((app) => movingCard(app, copy))].join("\n");
  const movingNote = moving.length > 0 ? `\n        <p>${escapeHtml(copy.apps.movingNote)}</p>` : "";
  const head = [
    `<meta name="description" content="${escapeHtml(copy.site.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(siteUrl)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(copy.site.name)}" />`,
    `<meta property="og:title" content="${escapeHtml(copy.site.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(copy.site.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(siteUrl)}" />`,
    `<meta name="twitter:card" content="summary" />`,
  ]
    .map((line) => `    ${line}`)
    .join("\n");
  const main = `    <main>
      <section class="apps" aria-labelledby="apps-heading">
        <h1 id="apps-heading">${escapeHtml(copy.apps.heading)}</h1>${movingNote}
        <ul class="app-list" role="list">
${cards}
        </ul>
      </section>
    </main>`;
  return page({ title: copy.site.title, head, main, apps, copy });
}

/**
 * Renders 404.html. Cloudflare serves it at the missing page's own address, at any depth, so
 * every link and asset path starts at the root.
 */
export function render404(apps, copy) {
  const main = `    <main class="not-found">
      <h1>${escapeHtml(copy.notFound.heading)}</h1>
      <p>${escapeHtml(copy.notFound.body)}</p>
      <p><a href="/">${escapeHtml(copy.notFound.home)}</a></p>
    </main>`;
  return page({
    title: copy.notFound.title,
    head: `    <meta name="robots" content="noindex" />`,
    main,
    apps,
    copy,
  });
}

/** Returns the body of the theme's `[data-theme="dark"]` rule, which holds its dark color tokens. */
export function darkTokens(tokensCss) {
  const match = tokensCss.match(/\[data-theme="dark"\]\s*\{([^}]*)\}/);
  if (!match) throw new Error('@wintermuted/ui-theme\'s tokens.css has no [data-theme="dark"] rule.');
  return match[1].trim();
}

function themeFile(file) {
  return readFileSync(require.resolve(`@wintermuted/ui-theme/${file}`), "utf8");
}

/**
 * Renders styles.css: the theme's stylesheets, its dark tokens for readers whose system is set to
 * dark, and src/styles.css. The theme applies its dark tokens only under `data-theme="dark"`, which
 * takes a script to set, so the page follows the system's setting with a media query instead.
 */
export function renderStyles() {
  const theme = THEME_FILES.map((file) => `/* @wintermuted/ui-theme/${file} */\n${themeFile(file).trim()}\n`);
  const dark = `/* The theme's dark tokens, from its [data-theme="dark"] rule in styles/tokens.css. */
@media (prefers-color-scheme: dark) {
  :root {
    ${darkTokens(themeFile("styles/tokens.css"))}
  }
}
`;
  const site = `/* src/styles.css */\n${readFileSync(join(root, "src", "styles.css"), "utf8").trim()}\n`;
  return [...theme, dark, site].join("\n");
}

/** Builds the site into `outDir`, replacing what's there, and returns `outDir`. */
export function build({ outDir = join(root, "dist"), siteUrl = process.env.SITE_URL || SITE_URL } = {}) {
  if (!/^https:\/\/[^/]+\/$/.test(siteUrl)) throw new Error(`SITE_URL must be a domain root, such as ${SITE_URL}.`);
  const apps = loadApps();
  const copy = loadCopy();
  rmSync(outDir, { recursive: true, force: true });
  cpSync(join(root, "public"), outDir, { recursive: true });
  writeFileSync(join(outDir, "index.html"), renderIndex(apps, copy, siteUrl));
  writeFileSync(join(outDir, "404.html"), render404(apps, copy));
  writeFileSync(join(outDir, "apps.json"), `${JSON.stringify(publishedApps(apps), null, 2)}\n`);
  writeFileSync(join(outDir, "styles.css"), renderStyles());
  writeFileSync(join(outDir, "robots.txt"), renderRobots(siteUrl));
  const pages = indexablePages(outDir, siteUrl).map(({ file, url }) => {
    if (!PAGE_SOURCES[file]) throw new Error(`Add ${file} to PAGE_SOURCES, so the sitemap can say when it changed.`);
    return { url, lastmod: lastChange(PAGE_SOURCES[file]) };
  });
  writeFileSync(join(outDir, "sitemap.xml"), renderSitemap(pages));
  return outDir;
}

if (resolve(process.argv[1] ?? "") === import.meta.filename) {
  console.log(`Built ${build()}`);
}
