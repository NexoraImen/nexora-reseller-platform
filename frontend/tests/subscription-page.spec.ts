import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const DIST_SUB_HTML = path.resolve(import.meta.dirname, "../dist/sub.html");

const SAMPLE_QR_SVG =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/><rect x="2" y="2" width="5" height="5" fill="#000"/><rect x="14" y="2" width="5" height="5" fill="#000"/><rect x="2" y="14" width="5" height="5" fill="#000"/><rect x="9" y="9" width="3" height="3" fill="#000"/></svg>',
  );

const TEMPLATES = [
  { id: "obsidian-orb", brand: "ParsNet VIP", status: "active" },
  { id: "aurora-ribbon", brand: "AriaCloud", status: "active" },
  { id: "cyber-tunnel", brand: "FiberLink", status: "warning" },
  { id: "porcelain-prism", brand: "SafaConnect", status: "ready" },
  { id: "solar-ring", brand: "RoyalNet VIP", status: "active" },
] as const;

const VIEWPORTS = [
  { width: 320, height: 700 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

function buildMockSubHtml(templateId: string, brand: string, status: string): string {
  const rawHtml = fs.readFileSync(DIST_SUB_HTML, "utf-8");
  const payload = {
    brand,
    template: templateId,
    subscription_url: `https://sub.brand.example/sub/e2e-${templateId}`,
    raw_url: `https://sub.brand.example/sub/e2e-${templateId}?raw=1`,
    qr_svg_data_uri: SAMPLE_QR_SVG,
    support_username: "partner_help",
    status,
    traffic: {
      used_gb: 14.5,
      total_gb: 50,
      remaining_gb: 35.5,
      remaining_percent: 71,
      is_unlimited: false,
    },
    time: {
      expire_at: "2028-02-15T12:00:00+00:00",
      activated_at: "2026-12-01T12:00:00+00:00",
      days_remaining: 24,
    },
    plan: {
      title: "طرح ۵۰ گیگ · ۱ ماهه",
      count_of_devices: 2,
    },
  };
  return rawHtml
    .replace("__SUB_TITLE__", brand)
    .replace("__SUB_THEME_COLOR__", "#06090e")
    .replace("__SUB_FAVICON__", SAMPLE_QR_SVG)
    .replace(
      "<!--__SUB_DATA__-->",
      `<script id="sub-data" type="application/json">${JSON.stringify(payload)}</script>`,
    );
}

test("white-label 3D subscription templates pass responsive, RTL, QR, deep-link, and fallback checks", async ({
  page,
  browser,
}) => {
  expect(fs.existsSync(DIST_SUB_HTML)).toBe(true);

  const consoleErrors: string[] = [];
  const failedAssets: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));
  page.on("response", (resp) => {
    if (resp.status() >= 400 && resp.url().includes("/sub-assets/")) {
      failedAssets.push(`${resp.status()} ${resp.url()}`);
    }
  });

  await page.route("**/sub/e2e-*", async (route) => {
    const url = route.request().url();
    const matched = TEMPLATES.find((t) => url.includes(`e2e-${t.id}`)) ?? TEMPLATES[0];
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: buildMockSubHtml(matched.id, matched.brand, matched.status),
    });
  });

  for (const tpl of TEMPLATES) {
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(`/sub/e2e-${tpl.id}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: tpl.brand })).toBeVisible();
    await expect(page.getByTestId("remaining-traffic")).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForFunction(() => {
        const state = document.querySelector("[data-scene-ready]")?.getAttribute("data-scene-ready");
        return state === "webgl" || state === "fallback";
      });
      const check = await page.evaluate(async () => {
        await document.fonts.ready;
        const text = document.body.innerText.toLowerCase();
        return {
          dir: document.documentElement.getAttribute("dir"),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          hasLeak: text.includes("nexora") || text.includes("connectix"),
          sceneState:
            document.querySelector("[data-scene-ready]")?.getAttribute("data-scene-ready") ?? "",
        };
      });

      expect(check.dir).toBe("rtl");
      expect(check.overflow).toBeLessThanOrEqual(1);
      expect(check.hasLeak).toBe(false);
      expect(["webgl", "fallback"]).toContain(check.sceneState);
    }

    // Verify interactive QR modal, OS tabs, support link, and copy button on mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("open-qr-btn").click();
    await expect(page.getByTestId("qr-image")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("qr-image")).toHaveCount(0);

    await page.getByRole("tab", { name: "اندروید" }).click();
    await expect(page.getByRole("link", { name: /v2rayNG/ })).toBeVisible();
    await page.getByRole("tab", { name: "آیفون" }).click();
    await expect(page.getByRole("link", { name: /Streisand/ })).toBeVisible();
    await expect(page.getByTestId("support-link")).toHaveAttribute(
      "href",
      "https://t.me/partner_help",
    );
  }

  // Verify WebGL unavailable fallback keeps entire page usable
  const fbContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await fbContext.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") {
        return null;
      }
      return (original as (...a: unknown[]) => unknown).call(this, type, ...args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const fbPage = await fbContext.newPage();
  await fbPage.route("**/sub/e2e-obsidian-orb", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: buildMockSubHtml("obsidian-orb", "ParsNet VIP", "active"),
    });
  });
  await fbPage.goto("/sub/e2e-obsidian-orb", { waitUntil: "networkidle" });
  await expect(fbPage.locator("[data-webgl-fallback='true']")).toBeVisible();
  await expect(fbPage.getByTestId("copy-sub-btn")).toBeVisible();
  await fbContext.close();

  expect(consoleErrors).toEqual([]);
  expect(failedAssets).toEqual([]);
});
