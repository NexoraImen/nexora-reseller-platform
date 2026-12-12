import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import type { DashboardData } from "../src/api";

declare global {
  interface Window {
    __motionSamples: { target: string; phase: string; x: number; y: number; opacity: number; strokeProgress?: number; points?: string }[];
    __chartExitSamples: Record<string, { connected: boolean; opacity: number }[]>;
  }
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`responsive native dialogs, request stability and logout (${reducedMotion})`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    let dashboardRequests = 0;
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.method() === "GET" && request.url().includes("/api/v1/dashboard?")) dashboardRequests++;
    });
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.__motionSamples = [];
      const seen = new WeakSet<Element>();
      const watch = (element: Element) => {
        if (seen.has(element)) return;
        seen.add(element);
        const sample = (phase: string) => {
          const style = getComputedStyle(element);
          const transform = new DOMMatrixReadOnly(style.transform);
          window.__motionSamples.push({
            target: element.getAttribute("data-motion-screen") ?? (element.matches(".customers-line") ? "chart-line" : element.matches(".animated-select-listbox") ? "dropdown" : element.matches("[data-motion-card]") ? `card-${element.getAttribute("data-motion-card")}` : "dialog"),
            phase,
            x: transform.m41,
            y: transform.m42,
            opacity: Number(style.opacity),
            ...(element.matches(".customers-line") ? {
              strokeProgress: Number.parseFloat(element.getAttribute("stroke-dasharray") ?? style.strokeDasharray),
              points: element.getAttribute("points") ?? "",
            } : {}),
          });
        };
        sample("insert");
        requestAnimationFrame(() => {
          if (element.isConnected) sample("frame");
        });
      };
      new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[data-motion-screen], .app-dialog, .animated-select-listbox, [data-motion-card], .customers-line")) watch(node);
          node.querySelectorAll("[data-motion-screen], .app-dialog, .animated-select-listbox, [data-motion-card], .customers-line").forEach(watch);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "ورود به پنل مدیریت", exact: true })).toBeVisible();
    expect(await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.check("16px Vazirmatn");
    })).toBe(true);
    await page.screenshot({ path: `../docs/evidence/mandatory-motion-final/login-subset-390-${reducedMotion}.png`, fullPage: true });
    const loginBox = await page.locator("form").first().boundingBox();
    expect(loginBox).not.toBeNull();
    expect(loginBox!.x).toBeGreaterThanOrEqual(0);
    expect(loginBox!.x + loginBox!.width).toBeLessThanOrEqual(391);
    await page.getByLabel("نام کاربری", { exact: true }).fill(process.env.E2E_ADMIN_USERNAME!);
    await page.getByLabel("گذرواژه", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    const dashboardResponse = page.waitForResponse((response) => response.url().includes("/api/v1/dashboard?") && response.request().method() === "GET");
    await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
    const dashboardData = (await (await dashboardResponse).json() as { data: DashboardData }).data;
    await expect(page.getByRole("heading", { name: "نمای کلی", exact: true })).toBeVisible();
    expect(await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => /\/(?:assets\/(?:records|audit)-[^/]+\.js|src\/(?:records|audit)\.tsx(?:\?|$))/.test(name)))).toEqual([]);
    await expect(page.locator(".metric-card:not(.skeleton)")).toHaveCount(4);
    await expect(page.locator("[data-motion-card]")).toHaveCount(4);
    await expect.poll(() => page.evaluate(() => window.__motionSamples.some((sample) => sample.target === "card-0" && sample.phase === "frame"))).toBe(true);
    const cardSamples = await page.evaluate(() => window.__motionSamples.filter((sample) => sample.target.startsWith("card-")));
    if (reducedMotion === "reduce") {
      expect(cardSamples.every((sample) => sample.x === 0 && sample.y === 0 && sample.opacity === 1)).toBe(true);
    } else {
      expect(cardSamples.some((sample) => sample.opacity < 1)).toBe(true);
    }
    await expect.poll(() => page.evaluate(() => window.__motionSamples.some((sample) => sample.target === "chart-line" && sample.phase === "frame"))).toBe(true);
    const lineSamples = await page.evaluate(() => window.__motionSamples.filter((sample) => sample.target === "chart-line"));
    if (reducedMotion === "reduce") {
      expect(lineSamples.every((sample) => sample.strokeProgress === 1)).toBe(true);
    } else {
      expect(lineSamples.some((sample) => sample.phase === "frame" && sample.strokeProgress! < 1)).toBe(true);
    }
    const line = page.locator(".customers-line");
    await expect.poll(() => line.evaluate((element) => Number.parseFloat(element.getAttribute("stroke-dasharray") ?? getComputedStyle(element).strokeDasharray))).toBe(1);
    const ceiling = Math.max(1, Math.ceil(Math.max(...dashboardData.growth.map((point) => Math.max(point.customers, point.resellers ?? 0))) / 4)) * 4;
    const expectedPoints = dashboardData.growth.map((point, index) => `${(index / (dashboardData.growth.length - 1)) * 640},${200 - (point.customers / ceiling) * 184}`).join(" ");
    await expect(line).toHaveAttribute("points", expectedPoints);
    expect(lineSamples.every((sample) => sample.points === expectedPoints)).toBe(true);
    const chartSettled = await line.evaluate((element) => ({
      strokeProgress: Number.parseFloat(element.getAttribute("stroke-dasharray") ?? getComputedStyle(element).strokeDasharray),
      strokeDasharray: element.getAttribute("stroke-dasharray"),
      points: element.getAttribute("points"),
    }));
    const firstCard = page.locator("[data-motion-card]").first();
    await firstCard.hover();
    if (reducedMotion === "reduce") {
      expect(await firstCard.evaluate((element) => getComputedStyle(element).transform)).toBe("none");
    } else {
      await expect.poll(() => firstCard.evaluate((element) => getComputedStyle(element).transform)).not.toBe("none");
    }
    await page.locator(".overview-head").hover();
    await page.locator(".plot-body").hover({ position: { x: 60, y: 40 } });
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.locator(".overview-head").hover();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.screenshot({ path: "../docs/evidence/mandatory-motion-final/admin-animated-390.png", fullPage: true });
    await expect.poll(() => page.evaluate(() => window.__motionSamples.some((sample) => sample.target === "overview" && sample.phase === "frame"))).toBe(true);
    const screenSamples = await page.evaluate(() => window.__motionSamples.filter((sample) => sample.target === "overview"));
    if (reducedMotion === "reduce") {
      expect(screenSamples.every((sample) => sample.x === 0 && sample.y === 0 && sample.opacity === 1)).toBe(true);
    } else {
      expect(screenSamples.some((sample) => sample.y > 0 && sample.opacity < 1)).toBe(true);
    }
    await expect.poll(() => page.locator("[data-motion-screen]").evaluate((element) => getComputedStyle(element).transform)).toBe("none");
    expect(dashboardRequests).toBe(1);
    const menu = page.getByRole("button", { name: "بازکردن منو" });
    for (let attempt = 0; attempt < 3; attempt++) {
      await menu.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(menu).toBeFocused();
    }
    const dialogSamples = await page.evaluate(() => window.__motionSamples.filter((sample) => sample.target === "dialog"));
    if (reducedMotion === "reduce") {
      expect(dialogSamples.every((sample) => sample.x === 0 && sample.y === 0 && sample.opacity === 1)).toBe(true);
      await menu.focus();
      await page.keyboard.down("Space");
      expect(await menu.evaluate((element) => getComputedStyle(element).transform)).toBe("none");
      await page.keyboard.up("Space");
    } else {
      expect(dialogSamples.some((sample) => sample.x > 0 && sample.opacity < 1)).toBe(true);
      await menu.click();
    }
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".sidebar.desktop")).toBeVisible();
    const sidebarWidth = () => page.locator(".sidebar.desktop").evaluate((element) => element.getBoundingClientRect().width);
    await page.getByRole("button", { name: "جمع کردن نوار کناری" }).click();
    await expect.poll(sidebarWidth).toBe(80);
    await expect(page.getByRole("navigation", { name: "ناوبری اصلی" }).getByRole("button", { name: "نمای کلی" })).toHaveAttribute("aria-current", "page");
    await page.screenshot({ path: "../docs/evidence/mandatory-motion-final/admin-sidebar-collapsed-1024.png", fullPage: true });
    await page.getByRole("button", { name: "گسترش نوار کناری" }).click();
    await expect.poll(sidebarWidth).toBe(240);
    await expect(menu).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(menu).toBeVisible();
    expect(dashboardRequests).toBe(1);
    await menu.click();
    await page.getByRole("dialog").getByRole("button", { name: "نمایندگان", exact: true }).click();
    await expect(page.getByRole("heading", { name: "نمایندگان", exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType("resource").some((entry) => /\/(?:assets\/records-[^/]+\.js|src\/records\.tsx(?:\?|$))/.test(entry.name)))).toBe(true);
    await page.getByRole("button", { name: "بازکردن منو" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "رویدادها", exact: true }).click();
    await expect(page.getByRole("heading", { name: "رویدادهای سامانه", exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType("resource").some((entry) => /\/(?:assets\/audit-[^/]+\.js|src\/audit\.tsx(?:\?|$))/.test(entry.name)))).toBe(true);
    await page.getByRole("button", { name: "بازکردن منو" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "نمایندگان", exact: true }).click();
    await expect(page.getByRole("heading", { name: "نمایندگان", exact: true })).toBeVisible();
    const statusFilter = page.getByRole("combobox", { name: "فیلتر وضعیت" });
    await statusFilter.click();
    const listbox = page.getByRole("listbox", { name: "فیلتر وضعیت" });
    await expect(listbox).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__motionSamples.some((sample) => sample.target === "dropdown" && sample.phase === "frame"))).toBe(true);
    const dropdownSamples = await page.evaluate(() => window.__motionSamples.filter((sample) => sample.target === "dropdown"));
    if (reducedMotion === "reduce") {
      expect(dropdownSamples.every((sample) => sample.y === 0 && sample.opacity === 1)).toBe(true);
    } else {
      expect(dropdownSamples.some((sample) => sample.y < 0 && sample.opacity < 1)).toBe(true);
    }
    const initialOption = await statusFilter.getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowDown");
    expect(await statusFilter.getAttribute("aria-activedescendant")).not.toBe(initialOption);
    await page.keyboard.press("Enter");
    await expect(listbox).toHaveCount(0);
    expect(dashboardRequests).toBe(1);
    await statusFilter.click();
    await expect(page.getByRole("listbox", { name: "فیلتر وضعیت" })).toBeVisible();
    await page.getByRole("option", { name: "همهٔ وضعیت‌ها", exact: true }).click();
    const add = page.getByRole("button", { name: "افزودن نماینده", exact: true });
    await expect(add).toBeVisible();
    await add.click();
    const dialog = page.getByRole("dialog");
    const nativeDialog = page.locator("dialog.app-dialog");
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.height).toBeGreaterThanOrEqual(160);
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    const bodyBox = await dialog.locator(".modal-scroll-body").boundingBox();
    expect(bodyBox).not.toBeNull();
    expect(bodyBox!.height).toBeGreaterThanOrEqual(80);
    await dialog.getByLabel("نام (الزامی)", { exact: true }).fill("پیش‌نویس آزمون حرکت");
    const formStatus = dialog.getByRole("combobox", { name: "وضعیت", exact: true });
    await formStatus.click();
    await expect(dialog.getByRole("listbox", { name: "وضعیت", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("listbox", { name: "وضعیت", exact: true })).toHaveCount(0);
    await expect(nativeDialog).toHaveAttribute("open", "");
    await expect(dialog.getByLabel("نام (الزامی)", { exact: true })).toHaveValue("پیش‌نویس آزمون حرکت");
    await expect(formStatus).toBeFocused();
    await page.keyboard.press("Escape");
    if (reducedMotion === "no-preference") await expect(nativeDialog).toHaveAttribute("data-exiting", "true");
    await expect(nativeDialog).toHaveCount(0);
    await expect(add).toBeFocused();
    expect(dashboardRequests).toBe(1);
    if (reducedMotion === "reduce") {
      expect(await page.locator("[data-motion-screen]").evaluate((element) => getComputedStyle(element).transform)).toBe("none");
      expect(await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length)).toBe(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (reducedMotion === "reduce") {
      mkdirSync("../.impeccable/review", { recursive: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.getByRole("navigation", { name: "ناوبری اصلی" }).getByRole("button", { name: "نمای کلی", exact: true }).click();
      await expect(page.getByRole("heading", { name: "نمای کلی", exact: true })).toBeVisible();
      await expect(page.locator(".metric-card:not(.skeleton)")).toHaveCount(4);
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      const desktopBoxes = await page.locator(".metric-card:not(.skeleton)").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        }),
      );
      expect(desktopBoxes.every((b) => Math.abs(b.height - desktopBoxes[0].height) <= 1)).toBe(true);
      await page.screenshot({ path: "../.impeccable/review/desktop.png", fullPage: true });

      await page.getByRole("tab", { name: "ستونی روزانه", exact: true }).click();
      await expect(page.getByRole("tab", { name: "ستونی روزانه", exact: true })).toHaveAttribute("aria-selected", "true");
      await page.screenshot({ path: "../.impeccable/review/bars-chart-1440.png", fullPage: true });
      await page.getByRole("tab", { name: "روند خطی", exact: true }).click();
      await expect(page.locator(".customers-line")).toBeVisible();

      await page.setViewportSize({ width: 768, height: 1000 });
      const tabletBoxes = await page.locator(".metric-card:not(.skeleton)").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, height: r.height };
        }),
      );
      expect(tabletBoxes[2].top - tabletBoxes[0].bottom).toBeGreaterThanOrEqual(12);
      expect(tabletBoxes[3].top - tabletBoxes[1].bottom).toBeGreaterThanOrEqual(12);

      await page.setViewportSize({ width: 1280, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
      await page.screenshot({ path: "../.impeccable/review/desktop-1280.png", fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });

      await page.getByRole("button", { name: "تغییر به پوستهٔ تیره", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.screenshot({ path: "../.impeccable/review/dark-overview-1440.png", fullPage: true });
      await page.getByRole("button", { name: "تغییر به پوستهٔ روشن", exact: true }).click();
      await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");

      await page.getByRole("navigation", { name: "ناوبری اصلی" }).getByRole("button", { name: "نمایندگان", exact: true }).click();
      await expect(page.getByRole("heading", { name: "نمایندگان", exact: true })).toBeVisible();
      await expect(page.locator("table[role='table'] tbody tr").first()).toBeVisible();
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      await page.getByRole("tab", { name: "فعال", exact: true }).click();
      await expect(page.getByRole("tab", { name: "فعال", exact: true })).toHaveAttribute("aria-selected", "true");
      await page.getByRole("tab", { name: "همه", exact: true }).click();
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      await page.screenshot({ path: "../.impeccable/review/records-desktop-1440.png", fullPage: true });

      await page.getByRole("navigation", { name: "ناوبری اصلی" }).getByRole("button", { name: "رویدادها", exact: true }).click();
      await expect(page.getByRole("heading", { name: "رویدادهای سامانه", exact: true })).toBeVisible();
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      await page.screenshot({ path: "../.impeccable/review/audit-1440.png", fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "بازکردن منو" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "نمای کلی", exact: true }).click();
      await expect(page.getByRole("heading", { name: "نمای کلی", exact: true })).toBeVisible();
      await expect(page.locator(".metric-card:not(.skeleton)")).toHaveCount(4);
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      await page.screenshot({ path: "../.impeccable/review/mobile.png", fullPage: true });

      await page.setViewportSize({ width: 360, height: 800 });
      await page.getByRole("button", { name: "بازکردن منو" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "نمایندگان", exact: true }).click();
      await expect(page.getByRole("heading", { name: "نمایندگان", exact: true })).toBeVisible();
      await expect(page.locator("table[role='table'] tbody tr").first()).toBeVisible();
      await expect(page.getByText(/در حال دریافت/)).toHaveCount(0);
      const statusBox = await page.getByRole("combobox", { name: "فیلتر وضعیت" }).boundingBox();
      const sortBox = await page.getByRole("combobox", { name: "مرتب‌سازی" }).boundingBox();
      expect(statusBox!.width).toBeGreaterThanOrEqual(120);
      expect(sortBox!.width).toBeGreaterThanOrEqual(120);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      await page.screenshot({ path: "../.impeccable/review/records-360.png", fullPage: true });
    }
    await page.getByRole("button", { name: "خروج", exact: true }).click();
    await expect(page.getByRole("heading", { name: "ورود به پنل مدیریت", exact: true })).toBeVisible();
    await expect(page.locator(".shell")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await page.request.get("/api/v1/me")).status()).toBe(401);
    expect(errors).toEqual([]);
    await testInfo.attach(`motion-samples-${reducedMotion}.json`, {
      body: JSON.stringify({ reducedMotion, samples: await page.evaluate(() => window.__motionSamples), chartSettled }, null, 2),
      contentType: "application/json",
    });
  });

  test(`chart states finish exit before replacement (${reducedMotion})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto("/");
    await page.getByLabel("نام کاربری", { exact: true }).fill(process.env.E2E_ADMIN_USERNAME!);
    await page.getByLabel("گذرواژه", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
    const chart = page.locator("[data-motion-section='chart']");
    const data = chart.locator("[data-chart-state='data']");
    const loading = chart.locator("[data-chart-state='loading']");
    await expect(data).toBeVisible();
    await expect.poll(() => data.evaluate((element) => Number(getComputedStyle(element).opacity))).toBe(1);

    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => { releaseRequest = resolve; });
    await page.route("**/api/v1/dashboard?*", async (route) => {
      await requestGate;
      await route.continue();
    });
    const trackExit = async (state: string) => {
      await page.evaluate((state) => {
        const element = document.querySelector(`[data-chart-state='${state}']`)!;
        window.__chartExitSamples ??= {};
        const samples: { connected: boolean; opacity: number }[] = [];
        window.__chartExitSamples[state] = samples;
        const sample = () => {
          samples.push({ connected: element.isConnected, opacity: Number(getComputedStyle(element).opacity) });
          if (element.isConnected) requestAnimationFrame(sample);
        };
        sample();
      }, state);
    };

    try {
      await trackExit("data");
      await page.getByRole("button", { name: "تازه‌سازی داشبورد" }).click();
      await expect(loading).toBeVisible();
      await expect(data).toHaveCount(0);
      await expect.poll(() => loading.evaluate((element) => Number(getComputedStyle(element).opacity))).toBe(1);
      expect(await chart.locator("[data-chart-state]").count()).toBe(1);
      await trackExit("loading");
      releaseRequest();
      await expect(data).toBeVisible();
      await expect(loading).toHaveCount(0);
      for (const state of ["data", "loading"]) {
        await expect.poll(() => page.evaluate((state) => window.__chartExitSamples[state].some((sample) => !sample.connected), state)).toBe(true);
        const samples = await page.evaluate((state) => window.__chartExitSamples[state], state);
        if (reducedMotion === "reduce") {
          const connected = samples.filter((sample) => sample.connected);
          expect(connected[0]?.opacity).toBe(1);
          expect(connected.every((sample) => sample.opacity === 0 || sample.opacity === 1)).toBe(true);
        } else {
          expect(samples.some((sample) => sample.connected && sample.opacity > 0 && sample.opacity < 1)).toBe(true);
        }
      }
      await testInfo.attach(`chart-exit-samples-${reducedMotion}.json`, {
        body: JSON.stringify({ reducedMotion, samples: await page.evaluate(() => window.__chartExitSamples) }, null, 2),
        contentType: "application/json",
      });
    } finally {
      releaseRequest();
      await page.unroute("**/api/v1/dashboard?*");
    }
  });
}

test("login password reveal, theme toggle and desktop capture", async ({ page }) => {
  mkdirSync("../.impeccable/review", { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "ورود به پنل مدیریت", exact: true })).toBeVisible();
  const pwdInput = page.getByLabel("گذرواژه", { exact: true });
  await pwdInput.fill("sample-secret");
  await expect(pwdInput).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "نمایش گذرواژه", exact: true }).click();
  await expect(pwdInput).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "مخفی‌سازی گذرواژه", exact: true }).click();
  await expect(pwdInput).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "تغییر به پوستهٔ تیره", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "تغییر به پوستهٔ روشن", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  await page.screenshot({ path: "../.impeccable/review/login-desktop.png", fullPage: true });

  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
