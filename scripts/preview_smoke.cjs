/* Verify the actual built, isolated preview; never print its credentials. */
const { chromium, expect } = require("../frontend/node_modules/@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const access = JSON.parse(fs.readFileSync(path.join(root, ".local/preview-access.json"), "utf8"));
const evidence = path.join(root, "docs/evidence");

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const result = { date: new Date().toISOString(), url: access.url, checks: [], screens: [] };
  const errors = [];
  const check = (name, condition) => { assert.ok(condition, name); result.checks.push(name); };
  try {
    const context = await browser.newContext({ baseURL: access.url, viewport: { width: 1440, height: 1000 } });
    // A freshly launched Python worker may need a moment to bind the port.
    let ready = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      try { ready = (await context.request.get("/", { timeout: 1000 })).status() === 200; } catch {}
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    check("preview server becomes ready", ready);
    const page = await context.newPage();
    page.on("pageerror", (err) => errors.push(err.message));
    const response = await page.goto("/");
    check("built index returns 200", response.status() === 200);
    check("preview index excluded from indexing", response.headers()["x-robots-tag"].includes("noindex"));
    await page.getByRole("heading", { name: "ورود به پنل مدیریت" }).waitFor();
    check("isolated preview label visible", await page.getByRole("note").isVisible());
    check("isolated mode selected; use connected smoke for primary data", await page.locator('meta[name="nexora-preview"]').getAttribute("content") === "isolated");
    check("anonymous API is protected", (await context.request.get("/api/v1/me")).status() === 401);
    check("anonymous schema is protected", (await context.request.get("/api/v1/schema")).status() === 401);
    const outside = await context.request.get("/.local/preview-access.json");
    check("private credential file is not served", !(await outside.text()).includes(access.admin.password));
    await page.screenshot({ path: path.join(evidence, "preview-login-desktop.png"), fullPage: true });
    result.screens.push("preview-login-desktop.png");
    const csrf = (await (await context.request.get("/api/v1/auth/csrf")).json()).data.csrf_token;
    const wrong = await context.request.post("/api/v1/auth/login", { headers: { "X-CSRFToken": csrf }, data: { username: access.admin.username, password: "invalid-preview-password" } });
    check("incorrect password rejected", wrong.status() === 401);
    await context.close();

    for (const role of ["admin", "reseller"]) {
      const ctx = await browser.newContext({ baseURL: access.url, viewport: { width: 1440, height: 1000 } });
      const p = await ctx.newPage();
      p.on("pageerror", (err) => errors.push(err.message));
      await p.goto("/");
      await p.getByLabel("نام کاربری", { exact: true }).fill(access[role].username);
      await p.getByLabel("گذرواژه", { exact: true }).fill(access[role].password);
      await p.getByRole("button", { name: "ورود به حساب", exact: true }).click();
      await p.getByRole("button", { name: "خروج", exact: true }).waitFor();
      const me = await (await ctx.request.get("/api/v1/me")).json();
      check(`${role} password login works`, me.data.role === role);
      for (const endpoint of ["/dashboard", "/reports", "/wallet/recharge-requests", ...(role === "admin" ? ["/admin/wallets", "/admin/resellers", "/admin/orders", "/admin/bots"] : ["/wallet", "/customers", "/orders", "/plans", "/bot"])]) {
        const res = await ctx.request.get(`/api/v1${endpoint}`);
        check(`${role} ${endpoint} returns 200`, res.status() === 200);
      }
      if (role === "reseller") {
        check("reseller cannot access admin wallets", (await ctx.request.get("/api/v1/admin/wallets")).status() === 403);
      }
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: path.join(evidence, `preview-${role}-desktop.png`), fullPage: true });
      result.screens.push(`preview-${role}-desktop.png`);
      await p.getByRole("button", { name: "کیف پول", exact: true }).click();
      await p.getByRole("heading", { name: "کیف پول و دفترکل", exact: true }).waitFor();
      await p.getByRole("region", { name: "درخواست‌های شارژ", exact: true }).waitFor();
      await expect(p.getByRole("button", { name: "تازه‌سازی", exact: true })).toBeEnabled();
      await expect(p.getByRole("button", { name: "تازه‌سازی درخواست‌ها", exact: true })).toBeEnabled();
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => document.fonts.ready);
      check(`${role} mobile has no horizontal overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.screenshot({ path: path.join(evidence, `preview-${role}-wallet-mobile.png`), fullPage: true });
      result.screens.push(`preview-${role}-wallet-mobile.png`);
      await ctx.close();
    }
    check("no browser runtime errors", errors.length === 0);
    result.runtimeErrors = errors;
    result.passed = true;
    fs.writeFileSync(path.join(evidence, "preview-validation.json"), JSON.stringify(result, null, 2));
    process.stdout.write(JSON.stringify({ passed: true, checks: result.checks.length, screenshots: result.screens.length }) + "\n");
  } finally { await browser.close(); }
})().catch((error) => { process.stderr.write(String(error) + "\n"); process.exitCode = 1; });
