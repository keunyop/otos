// After npm run build: node --test tests/sheets.browser.mjs
// Uses Playwright's Chromium or the local executable at CHROMIUM_PATH.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium, expect } from "@playwright/test";
import next from "next";
import sharp from "sharp";

const id = "00000000-0000-4000-8000-000000000001";
const setPath = "/setlists/" + id;
const song = (title, pages) => ({
  id: title,
  title,
  pages,
  page_sizes: Object.fromEntries(pages.map((page) => [page, [600, 800]])),
  owner: "author",
  library_id: id,
  description: "Band notes fixture",
  listening_url: null,
  likes: 0,
  liked: false,
});

// Exercise the built routes without a database or any cloud resources.
async function serve(t) {
  globalThis.otosPool = {
    async query(sql, args) {
      if (sql.includes("from otos.library_songs")) {
        const pages = args[0] === id ? ["z", "a"] : [];
        return {
          rows: [
            {
              ...song("library", pages),
              links: [],
              charts: pages.length
                ? [{ id: "original", label: "Original", pages }]
                : [],
            },
          ],
        };
      }
      throw new Error("Unexpected query");
    },
  };
  const app = next({ dev: false });
  await app.prepare();
  const handle = app.getRequestHandler();
  const server = createServer((req, res) => {
    if (req.method !== "GET" || req.url.startsWith("/api/"))
      return res.writeHead(404).end();
    handle(req, res);
  });
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await app.close();
    delete globalThis.otosPool;
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

test("reader and sheet printing", async (t) => {
  const baseURL = await serve(t);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const body = await sharp({
    create: { width: 600, height: 800, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  let fail = true;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (!url.pathname.startsWith("/api/sheet/")) return route.continue();
    if (fail && url.pathname.endsWith("/a"))
      return route.fulfill({ status: 503 });
    return route.fulfill({ contentType: "image/png", body });
  });
  await page.addInitScript(() => {
    window.prints = [];
    window.print = () => {
      const images = document.querySelectorAll("body > .printSheets img");
      window.prints.push(
        Array.from(images, (img) =>
          img.complete && img.naturalWidth
            ? img.getAttribute("src")
            : "unloaded",
        ),
      );
    };
  });

  async function checkPrint(label, pages) {
    await button(label).click();
    await page.waitForFunction(() => window.prints.length);
    assert.deepEqual(await page.evaluate(() => window.prints), [
      pages.map((p) => "/api/sheet/" + p),
    ]);
    const pdf = await page.pdf({ format: "Letter" });
    assert.equal(
      pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length,
      pages.length,
    );
    await expect(button(label)).toBeEnabled();
    await expect(page.locator(".printSheets")).toHaveCount(0);
  }

  await page.goto(setPath);
  await expect(button("Print all sheets")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Sign in to open this setlist" }),
  ).toBeVisible();
  await page.goto("/songs/" + id);
  await button("Print sheets").click();
  await expect(page.locator("main .printError[role=alert]")).toContainText(
    "Couldn’t load",
  );
  assert.deepEqual(await page.evaluate(() => window.prints), []);
  fail = false;
  await page.goto("/songs/" + id);
  await checkPrint("Print sheets", ["z", "a"]);
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await button("Enlarge").first().click();
    const viewer = page.locator("dialog .viewer");
    await expect(viewer).toBeVisible();
    assert.deepEqual(await viewer.boundingBox(), { x: 0, y: 0, width, height });
    await expect(page.locator(".viewerTools")).toBeHidden();
    await page.keyboard.press("ArrowRight");
    await expect(viewer.locator("img")).toHaveAttribute("src", "/api/sheet/a");
    await button("Show reader controls").click();
    await button("Zoom in").click();
    await expect(button("Zoom out")).toBeEnabled();
    await button("Close dialog").click();
  }
  await page.goto("/songs/" + id.slice(0, -1) + "2");
  await expect(button("Print sheets")).toHaveCount(0);
});
