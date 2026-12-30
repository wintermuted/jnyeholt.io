// Checks both pages in a real browser, as the Worker serves them: axe with the WCAG 2.2 AA tags in
// the light and dark themes, the keyboard, reflow at 320 CSS pixels, the 404 page from a nested
// path, and the response headers. Run with `npm run test:pages`.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const pages = [
  { name: "home page", path: "/", status: 200 },
  { name: "404 page", path: "/a/b/no-such-page", status: 404 },
];

for (const colorScheme of ["light", "dark"]) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const { name, path, status } of pages) {
      test(`the ${name} has no axe violations`, async ({ page }) => {
        const response = await page.goto(path);
        expect(response?.status()).toBe(status);
        const { violations, incomplete } = await new AxeBuilder({ page }).withTags(tags).analyze();
        expect(violations).toEqual([]);
        // axe can't measure contrast over a gradient or a translucent background and reports it as
        // incomplete, not as a pass, so every color must stay measurable.
        expect(incomplete.filter((result) => result.id === "color-contrast")).toEqual([]);
      });
    }

    test("the page uses the theme's colors for this setting", async ({ page }) => {
      await page.goto("/");
      const background = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--wm-color-bg").trim(),
      );
      expect(background).toBe(colorScheme === "dark" ? "#141414" : "#fff");
    });
  });
}

test("the 404 page has its styles and a working link home from a nested path", async ({ page }) => {
  await page.goto("/a/b/no-such-page");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  expect(await page.evaluate(() => document.styleSheets[0]?.cssRules.length ?? 0)).toBeGreaterThan(0);
  await page.getByRole("link", { name: "Go to the homepage" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1, name: "Apps" })).toBeVisible();
});

test("Tab reaches every link in page order, with a visible focus indicator", async ({ page }) => {
  await page.goto("/");
  const expected = await page.locator("a:visible, button").evaluateAll((anchors) => anchors.map((anchor) => anchor.href));
  const reached = [];
  for (let index = 0; index < expected.length; index += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element);
      return { href: element.href, outline: style.outlineStyle, width: style.outlineWidth };
    });
    expect(focused.outline, focused.href).toBe("solid");
    expect(focused.width, focused.href).toBe("2px");
    reached.push(focused.href);
  }
  expect(reached).toEqual(expected);
});

test("the footer's Apps button opens the list above it, and Escape closes it", async ({ page }) => {
  const { length } = await (await page.request.get("/apps.json")).json();
  for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport);
    for (const { path } of pages) {
      await page.goto(path);
      const button = page.getByRole("button", { name: "Apps" });
      const list = page.getByRole("navigation", { name: "Apps" });
      await expect(list).toBeHidden();
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(list.getByRole("link")).toHaveCount(length);
      const [buttonBox, listBox] = [await button.boundingBox(), await list.boundingBox()];
      expect(listBox.y).toBeGreaterThanOrEqual(0);
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(buttonBox.y);
      expect(listBox.x).toBeGreaterThanOrEqual(0);
      expect(listBox.x + listBox.width).toBeLessThanOrEqual(viewport.width);
      const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(violations).toEqual([]);
      await page.keyboard.press("Tab");
      await expect(list.getByRole("link").first()).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      await expect(button).toBeFocused();
    }
  }
});

test("an app's whole item opens it and is highlighted under the pointer, except its GitHub button", async ({ page }) => {
  await page.goto("/");
  const item = page.locator('[data-app="icon-builder"]');
  const background = () => item.evaluate((element) => getComputedStyle(element).backgroundColor);
  const linkAt = (locator) =>
    locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2).closest("a")?.href;
    });
  const before = await background();
  await item.hover();
  expect(await background()).not.toBe(before);
  expect(await linkAt(item.locator("img"))).toBe("https://icon-builder.jnyeholt.io/");
  expect(await linkAt(item.getByRole("link", { name: "Icon Builder on GitHub" }))).toBe("https://github.com/wintermuted/icon-builder");
});

test("another origin may read apps.json", async ({ request }) => {
  const response = await request.get("/apps.json");
  expect(response.headers()["access-control-allow-origin"]).toBe("*");
  expect(response.headers()["content-type"]).toContain("application/json");
});

test("every image on the home page loads", async ({ page }) => {
  await page.goto("/");
  const images = await page.locator("img").evaluateAll((elements) =>
    elements.map((image) => ({ src: image.getAttribute("src"), width: image.naturalWidth })),
  );
  expect(images.length).toBeGreaterThan(1);
  for (const image of images) expect(image.width, image.src).toBeGreaterThan(0);
});

test("nothing scrolls sideways at 320 CSS pixels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const { path } of pages) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("robots.txt is served as text and the sitemap as XML", async ({ request }) => {
  for (const [path, type] of [
    ["/robots.txt", "text/plain"],
    ["/sitemap.xml", "application/xml"],
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"].split(";")[0], path).toBe(type);
  }
});

test("every response has the template's six headers", async ({ request }) => {
  for (const path of ["/", "/styles.css", "/a/b/no-such-page"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["strict-transport-security"], path).toBe("max-age=31536000");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["x-frame-options"], path).toBe("SAMEORIGIN");
    expect(headers["content-security-policy"], path).toBe(
      "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
    );
    expect(headers["permissions-policy"], path).toBe(
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
  }
});
