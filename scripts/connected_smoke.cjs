/* Read-only live checks: authentication is the only POST; no purchases or bot sends. */
const { chromium, expect } = require("../frontend/node_modules/@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const access = JSON.parse(fs.readFileSync(path.join(root, ".local/connected-access.json"), "utf8"));
const baseURL = process.argv[2] || access.url;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const result = { date: new Date().toISOString(), mode: "connected", url: baseURL, checks: [], endpoints: {}, providerWrites: 0, payments: 0 };
  const check = (name, value) => { assert.ok(value, name); result.checks.push(name); };
  try {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { ready = (await ctx.request.get("/", { timeout: 1500 })).status() === 200; } catch {}
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    check("local connected worker ready", ready);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    check("connected mode labels primary data", await page.locator('meta[name="nexora-preview"]').getAttribute("content") === "connected");
    check("anonymous API protected", (await ctx.request.get("/api/v1/me")).status() === 401);
    await page.getByLabel("نام کاربری", { exact: true }).fill(access.admin.username);
    await page.getByLabel("گذرواژه", { exact: true }).fill(access.admin.password);
    await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
    await expect(page.getByRole("heading", { name: "نمای کلی", exact: true })).toBeVisible();
    const me = await (await ctx.request.get("/api/v1/me")).json();
    check("connected administrator session works", me.data.role === "admin");
    const dashboard = await (await ctx.request.get("/api/v1/dashboard?days=30", { timeout: 60000 })).json();
    check("live central connection available", dashboard.data.connectix.available === true);
    result.central = { available: dashboard.data.connectix.available, enabledPlans: dashboard.data.connectix.enabled_plans_count };
    for (const endpoint of ["/admin/resellers?per_page=100", "/admin/customers?per_page=100", "/admin/wallets", "/admin/orders", "/admin/plans", "/admin/bots", "/admin/connectix/clients", "/reports", "/wallet/recharge-requests", "/admin/audit-logs?page=1"]) {
      const res = await ctx.request.get("/api/v1" + endpoint, { timeout: 60000 });
      result.endpoints[endpoint] = { status: res.status() };
      check(`GET ${endpoint} succeeds`, res.status() === 200);
      const payload = await res.json();
      if (endpoint === "/admin/connectix/clients") {
        check("live clients available", payload.meta.available === true);
        result.central.clients = payload.meta.total;
      }
      if (endpoint === "/admin/bots") {
        result.bots = { configured: payload.data.filter((row) => row.bot.has_token).length, active: payload.data.filter((row) => row.bot.status === "active").length };
      }
    }
    for (const [label, heading] of [
      ["طرح‌ها", "طرح‌ها و سیاست قیمت‌گذاری"],
      ["کیف پول", "کیف پول و دفترکل"],
      ["گزارش‌ها", "گزارش‌های مالی و عملیاتی"],
      ["ربات تلگرام", "ربات تلگرام اختصاصی"],
      ["اکانت‌های سرویس", "اکانت‌های سرویس و نگاشت"],
    ]) {
      await page.getByRole("navigation", { name: "ناوبری اصلی" }).getByRole("button", { name: label, exact: true }).click();
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    }
    check("no browser runtime errors", errors.length === 0);
    result.runtimeErrors = errors;
    result.passed = true;
    fs.writeFileSync(path.join(root, "docs/evidence/connected-validation.json"), JSON.stringify(result, null, 2));
    process.stdout.write(JSON.stringify(result) + "\n");
    await ctx.close();
  } finally { await browser.close(); }
})().catch((error) => { process.stderr.write(String(error) + "\n"); process.exitCode = 1; });
