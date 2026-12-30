# jnyeholt.io

The homepage for [jnyeholt.io](https://jnyeholt.io/): a directory of Wintermuted's apps, each hosted at `https://<app>.jnyeholt.io/`.

It's a static page that a Cloudflare Worker serves as static assets, following [ADR 0008](https://github.com/wintermuted/corpo/blob/main/docs/adr/0008-host-each-app-on-cloudflare-workers-with-one-shared-deploy-token.md) and corpo's [hosting runbook](https://github.com/wintermuted/corpo/blob/main/hosting/README.md). The page needs no JavaScript.

## What's here

| Path | What it is |
|---|---|
| [`data/apps.json`](data/apps.json) | One entry for each app in the hosting Epic, [wintermuted/corpo#407](https://github.com/wintermuted/corpo/issues/407) |
| [`src/en.json`](src/en.json) | The page's English copy |
| [`src/build.mjs`](src/build.mjs) | Builds `dist/`: `index.html` and `404.html` from the data and the copy, `styles.css` from [Wintermuted UI](https://github.com/wintermuted/wintermuted-ui)'s theme and [`src/styles.css`](src/styles.css), `apps.json`, `robots.txt` and `sitemap.xml`, and everything in `public/` unchanged |
| [`src/search.mjs`](src/search.mjs) | Writes `robots.txt` and `sitemap.xml`, following corpo's [search standard](https://github.com/wintermuted/corpo/blob/main/search/STANDARD.md) |
| [`public/_headers`](public/_headers) | The hosting template's security headers, `noindex` for previews, and read access to `/apps.json` from any origin |
| [`public/icons/`](public/icons) | The apps' own marks, as [the blog](https://jnyeholt.dev/)'s project pages show them. The Inventory, Lit RPG Adventures, Pixel Art Builder, and JSON Resume Preview marks come from [Icon Builder's SVG assets](https://github.com/wintermuted/icon-builder/tree/main/assets/svg). JSON Resume Preview's mark is kept here ready for when the app is listed. |
| [`src/lucide/`](src/lucide) | [Lucide](https://lucide.dev/) icons, under [their license](src/lucide/LICENSE), for apps without a mark |
| [`src/octicons/`](src/octicons) | The GitHub mark from [Octicons](https://primer.style/octicons/), under [their license](src/octicons/LICENSE), for the footer's link to this repository |
| [`wrangler.jsonc`](wrangler.jsonc) | The Worker's configuration: the Worker `jnyeholt-io`, with the custom domain `jnyeholt.io` |
| [`vite.config.mjs`](vite.config.mjs) | The local development server |
| [`tests/`](tests) | `site.test.mjs` checks the data, the built pages, the headers and the Worker's configuration. `dev.test.mjs` checks the development server. `pages.spec.mjs` checks both pages in Chromium. |
| [`.github/workflows/`](.github/workflows) | CI and the deploy, and the hosting template's preview workflows |

## Develop

Use Node 26, from [`.nvmrc`](.nvmrc), and the npm 11 that comes with it. [`.npmrc`](.npmrc) sets `strict-allow-scripts`, and `allowScripts` in `package.json` turns off esbuild's and workerd's install scripts, which Wrangler doesn't need.

```sh
npm ci
npm run build       # writes dist/
npm run dev         # serves the site with Vite, and rebuilds and reloads it when a source changes
npm test            # the data, the built pages, the headers, wrangler.jsonc and the dev server
npm run test:pages  # builds dist/, then runs axe and the page checks in Chromium against `wrangler dev`
npx wrangler dev    # serves dist/ at http://localhost:8787 the way the Worker does
```

Vite is only for local development: [`vite.config.mjs`](vite.config.mjs) runs `src/build.mjs` and serves `dist/`, so the page is the one that's deployed plus Vite's reload script. It doesn't apply [`public/_headers`](public/_headers) or the Worker's redirects. To check those, use `npx wrangler dev`, which runs Cloudflare's own runtime and serves the last build. The browser checks, the previews and the deploy use Wrangler too.

In the GitHub Copilot app, [`.github/github-app.yml`](.github/github-app.yml) runs `npm ci` when a session starts and adds a **Run** button for `npm run dev`. Both use [Volta](https://volta.sh/) to get Node 26. Vite takes the next free port from 5173, so sessions don't collide. `npm run test:pages` reuses any server on 8787, so stop a `wrangler dev` from another session first.

`npm run test:pages` needs Chromium for the lockfile's Playwright version (`npx playwright install chromium`). CI runs it in the matching Playwright image.

After any dependency change, run `npm run lockfile:normalize`, so every package in `package-lock.json` resolves from the public npm registry. CI checks it with `npm run lockfile:check`.

## Mark an app live

An app's entry in [`data/apps.json`](data/apps.json) has:

- `id`: the repository's name, which is also its subdomain unless `subdomain` says otherwise;
- `name`: the app's own name, from its page title or web manifest;
- `icon`: either `icons/<file>.svg`, the app's mark in [`public/icons/`](public/icons), or `lucide:<name>`, a [Lucide](https://lucide.dev/icons/) icon in [`src/lucide/`](src/lucide). Use the same icon as the app's project page on the blog. If it has none, use the blog's default for its kind, such as `lucide:globe` for a web app;
- `description`: the repository's one-line description on GitHub. The page doesn't show it;
- `public`: whether the repository is public;
- `live`: whether the app is served at its new address;
- `path`, optionally: the page to link to, when it isn't `/`, such as wintermuted-ui's `/showcase/`;
- `subdomain`, optionally: the app's subdomain, when it isn't its `id`. Only overworld has one: Go By Transit is at `go-by-transit.jnyeholt.io`, as corpo's [ADR 0009](https://github.com/wintermuted/corpo/blob/main/docs/adr/0009-serve-go-by-transit-at-go-by-transit-jnyeholt-io.md) decides. Any other app needs an ADR of its own first.

While `live` is `false`, the page lists the app as Moving and links to its repository on GitHub. A private repository that isn't live isn't listed at all.

When an app has moved, as step 3 of the [hosting runbook](https://github.com/wintermuted/corpo/blob/main/hosting/README.md#3-check-the-new-address) checks:

1. Check that `https://<id>.jnyeholt.io/`, or `https://<subdomain>.jnyeholt.io/` if it has a `subdomain`, plus its `path`, returns 200 with the app's own content, not only a status, for example with `curl -sL https://<id>.jnyeholt.io/ | grep '<title>'`.
2. In a pull request, set its `live` to `true`. If its repository is private, also fill in its `description` from the repository's description on GitHub; the build fails without one.
3. Check that its `name` and `description` still match its title or manifest and its repository's description.

`npm test` fails if a live app's link isn't `https://<id>.jnyeholt.io/...`, or its `subdomain`'s, if an app other than overworld has a `subdomain`, or if anything links to the old GitHub Pages address, which Safe Browsing flags ([wintermuted/corpo#403](https://github.com/wintermuted/corpo/issues/403)).

## App switcher

The **Apps** button in the footer opens a list of every live app. It's a native popover, so it needs no JavaScript.

The build also writes the list to [`/apps.json`](https://jnyeholt.io/apps.json), as an array of `{ id, name, url, icon }`, where `icon` is the app's icon as an SVG data URL, so the switcher in each app's own footer can stay current without a release. Marking an app live adds it to both. An app that isn't live is never in either, so a private app's name isn't published early. Other apps read this file, so keep its address and fields stable.

## Search engines

The build lists every page in `sitemap.xml` that has a canonical URL of its own, and leaves out pages marked `noindex`, such as the 404 page. The build fails if a page has neither. Each page's `lastmod` is when Git last recorded a change to the files its content comes from, `PAGE_SOURCES` in [`src/build.mjs`](src/build.mjs). A shallow clone doesn't have those dates, so the build leaves them out there, and CI's `build` job checks out the full history.

## Deploy

CI builds the site and keeps it as the `site` artifact. On a push to `main`, once the tests and the page checks pass, the `cloudflare` job deploys that artifact with the Wrangler version the lockfile pins, and `cloudflare-health` checks `https://jnyeholt.io/`. To deploy again, re-run the latest run on `main`.

- The deploy uses the shared Cloudflare token in the `cloudflare` environment, which only `main` can read. The job that holds it runs only Wrangler: no `npm ci`, no repository scripts and no pull request code.
- Each pull request from a branch of this repository gets a preview at `pr-<number>-jnyeholt-io.wintermuted.workers.dev`, posted as a comment, and the preview is deleted when the pull request closes.
- Wrangler attaches the custom domain `jnyeholt.io` on the first deploy and adds its DNS record. Don't change DNS by hand, and never use `mail.jnyeholt.io`, which sends Player Character's sign-in email.
- `Strict-Transport-Security` is `max-age=31536000`, with no `includeSubDomains` or `preload`: on the apex, either would reach every subdomain of jnyeholt.io.
- There's no `www.jnyeholt.io`.

To roll back, open the Worker's **Deployments** tab in Cloudflare and roll back to the previous version, or run `npx wrangler rollback`.

## Report a problem

[Open an issue](https://github.com/wintermuted/jnyeholt.io/issues), including anything that stops you from using the page with a keyboard, a screen reader, zoom or your color settings.
