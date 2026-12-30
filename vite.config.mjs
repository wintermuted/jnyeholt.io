// The local development server, `npm run dev`. Vite only serves the site here: src/build.mjs still
// builds it, and CI and the deploys don't use Vite.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { defineConfig } from "vite";

const root = import.meta.dirname;
const dist = join(root, "dist");
const sources = ["data", "public", "src"].map((folder) => join(root, folder));

/**
 * Builds dist/ in a new process, so a change to src/build.mjs itself applies too. It blocks the
 * server until it's done, so the browser never gets a half-built site.
 */
function build() {
  execFileSync(process.execPath, [join(root, "src", "build.mjs")], { stdio: "pipe" });
}

/** Builds the site when the server starts and after each change to its sources, then reloads the browser. */
function homepage() {
  return {
    name: "homepage",
    apply: "serve",
    configureServer(server) {
      build();

      const { client } = server.environments;
      let pending;
      const rebuild = () => {
        try {
          build();
        } catch (error) {
          const message = String(error.stderr ?? error).trim();
          server.config.logger.error(message, { timestamp: true });
          client.hot.send({ type: "error", err: { message, stack: "" } });
          return;
        }
        client.moduleGraph.invalidateAll();
        client.hot.send({ type: "full-reload" });
      };
      server.watcher.add(sources);
      server.watcher.on("all", (event, file) => {
        if (!sources.some((folder) => file.startsWith(folder + sep))) return;
        server.config.logger.info(`${relative(root, file)} changed`, { timestamp: true });
        clearTimeout(pending);
        // One save or a Git checkout can change several files, which need only one build.
        pending = setTimeout(rebuild, 50);
      });

      // Runs after Vite has looked for a file, so an unknown page gets 404.html, as the Worker does.
      return () => {
        server.middlewares.use(async (request, response, next) => {
          if (request.url === "/index.html" || request.url === "/404.html") return next();
          try {
            const html = readFileSync(join(dist, "404.html"), "utf8");
            response.statusCode = 404;
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end(await server.transformIndexHtml("/404.html", html));
          } catch (error) {
            next(error);
          }
        });
      };
    },
  };
}

export default defineConfig({
  root: dist,
  publicDir: false,
  appType: "mpa",
  plugins: [homepage()],
  // The build replaces dist/, so only its sources are watched.
  server: { host: "127.0.0.1", watch: { ignored: ["**/dist/**"] } },
});
