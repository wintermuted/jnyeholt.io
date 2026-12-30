// Checks the local development server, which nothing else in CI runs. Run with `npm test`.
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..");
let server;
let address;

before(async () => {
  server = await createServer({ configFile: join(root, "vite.config.mjs"), logLevel: "silent", server: { port: 0 } });
  await server.listen();
  address = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(() => server?.close());

test("the development server gives an unknown page the site's 404 page", async () => {
  const [home, missing] = await Promise.all(["/", "/a/b/no-such-page"].map((path) => fetch(address + path)));
  assert.equal(home.status, 200);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /<h1>Page not found<\/h1>/);
});

test("the development server builds the site again after a source changes, then reloads the browser", async (t) => {
  const built = join(root, "dist", "index.html");
  rmSync(built);
  const { hot } = server.environments.client;
  const message = await new Promise((done) => {
    t.mock.method(hot, "send", done);
    server.watcher.emit("all", "change", join(root, "data", "apps.json"));
  });
  assert.deepEqual(message, { type: "full-reload" });
  assert.ok(existsSync(built));
});
