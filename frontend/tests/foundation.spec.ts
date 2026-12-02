import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { writeFileSync } from "node:fs";

async function login(page: Page, username: string, password: string) {
  await page.goto("/");
  await page.getByLabel("نام کاربری", { exact: true }).fill(username);
  await page.getByLabel("گذرواژه", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "نمای کلی", exact: true }),
  ).toBeVisible();
}

async function navigate(page: Page, label: string) {
  if ((page.viewportSize()?.width ?? 1440) < 1024) {
    await page.getByRole("button", { name: "بازکردن منو" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: label, exact: true })
      .click();
  } else
    await page
      .getByRole("navigation", { name: "ناوبری اصلی" })
      .getByRole("button", { name: label, exact: true })
      .click();
}

test("dashboard marks unavailable financial data and stays responsive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  await expect(
    page.getByRole("heading", { name: "نمای کلی", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("فروش و سفارش‌های سرویس")).toBeVisible();
  await expect(page.getByText("در انتظار پیکربندی").first()).toBeVisible();
  await expect(page.getByText("کل مشتریان", { exact: true })).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText.toLowerCase()).not.toContain("connectix");
  await page.screenshot({
    path: "../docs/evidence/ui-dashboard-1440.png",
    fullPage: true,
  });

  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      direction: document.documentElement.dir,
    }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(width);
    expect(layout.direction).toBe("rtl");
    await expect(
      page.getByRole("heading", { name: "نمای کلی", exact: true }),
    ).toBeVisible();
  }
});

async function write(
  request: APIRequestContext,
  path: string,
  data: unknown,
  method = "POST",
) {
  const csrf = await request.get("/api/v1/auth/csrf");
  expect(csrf.ok()).toBe(true);
  return request.fetch(`/api/v1${path}`, {
    method,
    headers: { "X-CSRFToken": (await csrf.json()).data.csrf_token },
    data,
  });
}

test("admin creates reseller; reseller creates, edits and archives owned customer; RTL and dialog checks", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  await navigate(page, "نمایندگان");
  await expect(page.getByText("هنوز رکوردی ثبت نشده")).toBeVisible();
  await page
    .getByRole("button", { name: "افزودن نماینده", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const password = "Synthetic-E2E!53xq9";
  await dialog
    .getByLabel("نام (الزامی)", { exact: true })
    .fill("نمایندگی آزمایشی با نام فارسی طولانی برای بررسی نمایش");
  await dialog.getByLabel("نام کاربری (الزامی)").fill("reseller-test");
  await dialog.getByLabel("گذرواژهٔ اولیه").fill(password);
  await dialog.getByLabel("سقف مشتریان").fill("۲");
  const lowBalanceThreshold = dialog.getByLabel("آستانهٔ هشدار کمبود موجودی (تومان)");
  await lowBalanceThreshold.fill("25000");
  await expect(lowBalanceThreshold).toHaveValue("۲۵٬۰۰۰");
  await dialog.getByLabel("ویرایش مشتری").check();
  await dialog.getByLabel("بایگانی مشتری").check();
  await dialog.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "رکورد ایجاد شد." }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", {
      name: "نمایندگی آزمایشی با نام فارسی طولانی برای بررسی نمایش",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ورود به پنل مدیریت" }),
  ).toBeVisible();
  await login(page, "reseller-test", password);
  await navigate(page, "مشتریان");
  const createdCustomer = await write(page.request, "/customers", {
    name: "مشتری آزمایشی با نام طولانی فارسی برای کنترل اندازه جدول",
    email: "synthetic@example.invalid",
    phone: "TEST-ONLY-123",
  });
  expect(createdCustomer.status()).toBe(201);
  await page.getByRole("button", { name: "تازه‌سازی", exact: true }).click();
  await expect(
    page.getByRole("cell", {
      name: "مشتری آزمایشی با نام طولانی فارسی برای کنترل اندازه جدول",
      exact: true,
    }),
  ).toBeVisible();
  const layouts: unknown[] = [];
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(
      page.getByRole("heading", { name: "مشتریان", exact: true }),
    ).toBeVisible();
    const layout = await page.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      direction: document.documentElement.dir,
    }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(width);
    expect(layout.direction).toBe("rtl");
    await page
      .getByRole("button", { name: "ویرایش", exact: true })
      .click();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByLabel("نام (الزامی)", { exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() =>
        document.querySelector("dialog")?.contains(document.activeElement),
      ),
    ).toBe(true);
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "ویرایش", exact: true }),
    ).toBeFocused();
    if (width === 360) {
      await navigate(page, "نمای کلی");
      await navigate(page, "مشتریان");
      await expect(
        page.getByRole("heading", { name: "مشتریان", exact: true }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole("cell", {
        name: "مشتری آزمایشی با نام طولانی فارسی برای کنترل اندازه جدول",
        exact: true,
      }),
    ).toBeVisible();
    layouts.push({ ...layout, modal: bounds });
    await page.screenshot({
      path: `../docs/evidence/ui-${width}.png`,
      fullPage: true,
    });
  }
  writeFileSync(
    "../docs/evidence/ui-layouts.json",
    JSON.stringify(layouts, null, 2),
  );
  await page.getByRole("button", { name: "ویرایش", exact: true }).click();
  await dialog
    .getByLabel("نام (الزامی)", { exact: true })
    .fill("مشتری ویرایش‌شده");
  await dialog.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "مشتری ویرایش‌شده", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "بایگانی", exact: true }).click();
  await dialog
    .getByRole("button", { name: "بایگانی مشتری", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "بایگانی‌شده", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ورود به پنل مدیریت" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("reseller starts combined customer and subscription flow and receives credentials only after success", async ({
  page,
}) => {
  const password = "Synthetic-Flow!52xq9";
  const planId = "f6064afb-9547-438c-8ced-6359356cf230";
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  const created = await write(page.request, "/admin/resellers", {
    name: "Combined flow",
    username: "combined-flow",
    password,
    profile: "standard",
    max_customers: 10,
  });
  expect(created.status()).toBe(201);
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ورود به پنل مدیریت" }),
  ).toBeVisible();

  await page.route("**/api/v1/dashboard?days=30", async (route) => {
    const dates = Array.from({ length: 30 }, (_, offset) => {
      const date = new Date(Date.UTC(2026, 10, 3 + offset));
      return date.toISOString().slice(0, 10);
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          resellers: 0,
          active_resellers: 0,
          customers: 0,
          customers_active: 0,
          period: {
            days: 30,
            start_date: dates[0],
            end_date: dates.at(-1),
            timezone: "Asia/Tehran",
          },
          growth: dates.map((date) => ({ date, customers: 0 })),
          recent_records: [],
          recent_activities: [],
          connectix: {
            available: true,
            enabled_plans_count: 1,
            enabled_plans: [
              {
                id: planId,
                title: "طرح آزمایشی مرورگر",
                sell_price: 80000,
                reseller_price_toman: 80000,
                retail_price_toman: 100000,
                profit_toman: 20000,
                traffic_amount: 30,
                full_period_text: "1 month",
                type: "Premium",
                count_of_devices: 1,
              },
            ],
          },
          wallet: {
            available: 200000,
            held: 0,
            total_available: 200000,
            total_held: 0,
            currency: "IRT",
          },
          subscriptions: {
            linked_customers: 0,
            succeeded_orders: 0,
            unknown_orders: 0,
            total_sales_toman: 0,
            currency: "IRT",
          },
          financial_summary: {
            failed_orders: 0,
            total_retail_toman: 0,
            total_profit_toman: 0,
            currency: "IRT",
          },
          alerts: {
            low_balance: false,
            low_balance_threshold_toman: 200000,
          },
          telegram: { status: "unconfigured", bot_username: "" },
        },
      }),
    });
  });

  await login(page, "combined-flow", password);
  await navigate(page, "مشتریان");

  let dispatchCount = 0;
  await page.route("**/api/v1/orders", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const request = route.request().postDataJSON();
    expect(request.operation).toBe("create_client");
    expect(request.plan_id).toBe(planId);
    expect(request.customer_name).toBe("مشتری آزمایشی صدور");
    expect(request.vpn_password).toBe("TEST123");
    dispatchCount += 1;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          order: {
            id: "f80a0bde-2a26-4c76-b443-e730ff6399ef",
            status: "succeeded",
            plan_title: "طرح آزمایشی مرورگر",
          },
          replayed: false,
          provisioning: {
            client_id: "a10a0bde-2a26-4c76-b443-e730ff6399ef",
            text_to_copy: "username: synthetic\npassword: TEST123",
          },
        },
      }),
    });
  });

  await page
    .getByRole("button", {
      name: "افزودن مشتری و تحویل اشتراک",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel("نام مشتری در نکسورا (الزامی)")
    .fill("مشتری آزمایشی صدور");
  await dialog
    .getByLabel("گذرواژهٔ سرویس (۵ تا ۸ نویسه)")
    .fill("TEST123");
  await dialog
    .getByRole("button", { name: "تأیید و پرداخت از کیف پول" })
    .click();

  await expect(
    page.getByText("مشتری ساخته شد و اشتراک «طرح آزمایشی مرورگر» آمادهٔ تحویل است."),
  ).toBeVisible();
  await expect(page.getByText("username: synthetic")).toBeVisible();
  expect(dispatchCount).toBe(1);
});

test("failed login, list retry, quota and stale edit handling", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("نام کاربری", { exact: true })
    .fill(process.env.E2E_ADMIN_USERNAME!);
  await page.getByLabel("گذرواژه", { exact: true }).fill("incorrect-password");
  await page.getByRole("button", { name: "ورود به حساب", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("نام کاربری", { exact: true })).toHaveValue(
    process.env.E2E_ADMIN_USERNAME!,
  );
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  const password = "Browser-Check!83xq9";
  const created = await write(page.request, "/admin/resellers", {
    name: "Negative paths",
    username: "negative-test",
    password,
    profile: "standard",
    max_customers: 1,
  });
  expect(created.status()).toBe(201);
  await page.getByRole("button", { name: "خروج", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ورود به پنل مدیریت" }),
  ).toBeVisible();
  await login(page, "negative-test", password);
  // Only the transport failure is simulated; every successful operation uses the disposable database.
  await page.route("**/api/v1/customers?*", (route) => route.abort(), {
    times: 1,
  });
  await navigate(page, "مشتریان");
  await expect(page.getByRole("alert")).toContainText("ارتباط برقرار نشد");
  await page.getByRole("button", { name: "تلاش دوباره", exact: true }).click();
  await expect(page.getByText("هنوز رکوردی ثبت نشده")).toBeVisible();
  const first = await write(page.request, "/customers", {
    name: "First customer",
  });
  expect(first.status()).toBe(201);
  const customer = (await first.json()).data;
  await page.getByRole("button", { name: "تازه‌سازی", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "First customer", exact: true }),
  ).toBeVisible();
  const overQuota = await write(page.request, "/customers", {
    name: "Over quota customer",
  });
  expect(overQuota.status()).toBe(409);
  expect(await overQuota.text()).toContain("سقف مشتریان");
  await page.getByRole("button", { name: "ویرایش", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const changed = await write(
    page.request,
    `/customers/${customer.id}`,
    {
      name: "Concurrent change",
      expected_version: 1,
    },
    "PATCH",
  );
  expect(changed.status()).toBe(200);
  await dialog.getByLabel("نام (الزامی)", { exact: true }).fill("Stale draft");
  await dialog.getByRole("button", { name: "ذخیره", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "اطلاعات تغییر کرده است",
  );
  await expect(dialog.getByLabel("نام (الزامی)", { exact: true })).toHaveValue(
    "Stale draft",
  );
  expect(
    (await (await page.request.get(`/api/v1/customers/${customer.id}`)).json())
      .data.name,
  ).toBe("Concurrent change");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "تازه‌سازی", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "Concurrent change", exact: true }),
  ).toBeVisible();
  await page.getByLabel("جست‌وجوی نام").fill("absent");
  await page.getByRole("button", { name: "جست‌وجو", exact: true }).click();
  await expect(page.getByText("نتیجه‌ای پیدا نشد")).toBeVisible();
  await page
    .getByRole("button", { name: "پاک‌کردن فیلترها", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Concurrent change", exact: true }),
  ).toBeVisible();
  await page.context().clearCookies();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "ورود به پنل مدیریت" }),
  ).toBeVisible();
  await expect(page.getByText("Concurrent change")).toHaveCount(0);
});

test("basic permissions, live revocation and admin password reset", async ({
  page,
  browser,
}) => {
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  const password = "Synthetic-Policy!67xq9";
  const created = await write(page.request, "/admin/resellers", {
    name: "Policy paths",
    username: "policy-test",
    password,
    profile: "basic",
  });
  expect(created.status()).toBe(201);
  const tenant = (await created.json()).data;
  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173",
  });
  try {
    const reseller = await context.newPage();
    await login(reseller, "policy-test", password);
    await navigate(reseller, "مشتریان");
    const first = await write(reseller.request, "/customers", {
      name: "Policy customer",
    });
    expect(first.status()).toBe(201);
    await reseller
      .getByRole("button", { name: "تازه‌سازی", exact: true })
      .click();
    await expect(
      reseller.getByRole("cell", { name: "Policy customer", exact: true }),
    ).toBeVisible();
    await expect(
      reseller.getByRole("button", { name: "ویرایش", exact: true }),
    ).toHaveCount(0);
    await expect(
      reseller.getByRole("button", { name: "بایگانی", exact: true }),
    ).toHaveCount(0);
    expect(
      (await reseller.request.get("/api/v1/admin/resellers")).status(),
    ).toBe(403);
    const revoked = await write(
      page.request,
      `/admin/resellers/${tenant.id}`,
      {
        expected_version: 1,
        profile: "custom",
        permissions: ["customers.read"],
      },
      "PATCH",
    );
    expect(revoked.status()).toBe(200);
    const denied = await write(reseller.request, "/customers", {
      name: "Denied draft",
    });
    expect(denied.status()).toBe(403);
    expect(
      (await (await reseller.request.get("/api/v1/customers")).json()).meta
        .total,
    ).toBe(1);
    await reseller.reload();
    await navigate(reseller, "مشتریان");
    await expect(
      reseller.getByRole("button", {
        name: "افزودن مشتری و تحویل اشتراک",
        exact: true,
      }),
    ).toHaveCount(0);
    await navigate(page, "نمایندگان");
    const row = page.getByRole("row").filter({
      has: page.getByRole("cell", { name: "Policy paths", exact: true }),
    });
    await row.getByRole("button", { name: "گذرواژه", exact: true }).click();
    const reset = page.getByRole("dialog");
    const newPassword = password + "Reset";
    await reset.getByLabel("گذرواژهٔ جدید").fill(newPassword);
    await reset
      .getByRole("button", { name: "تغییر گذرواژه", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "گذرواژه تغییر کرد" }),
    ).toBeVisible();
    expect((await reseller.request.get("/api/v1/me")).status()).toBe(401);
    await reseller.reload();
    await expect(
      reseller.getByRole("heading", { name: "ورود به پنل مدیریت" }),
    ).toBeVisible();
    await login(reseller, "policy-test", newPassword);
  } finally {
    await context.close();
  }
});

test("scoped dashboards use real data, date filters, accessible charts and responsive layouts", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(
    page,
    process.env.E2E_ADMIN_USERNAME!,
    process.env.E2E_ADMIN_PASSWORD!,
  );
  const username = "visual-reseller-" + "long-name-".repeat(4);
  const password = "Synthetic-Visual!67xq9";
  const created = await write(page.request, "/admin/resellers", {
    name: "نمایندگی آزمایشی سپهر، ویژهٔ بررسی رابط فارسی",
    username,
    password,
    profile: "standard",
    max_customers: 20,
  });
  expect(created.status()).toBe(201);
  const other = await write(page.request, "/admin/resellers", {
    name: "نمایندگی آزمایشی آبان",
    username: "visual-other",
    password,
    profile: "standard",
  });
  expect(other.status()).toBe(201);
  const context = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173",
    hasTouch: true,
  });
  const layouts: unknown[] = [];
  const stage = process.env.E2E_VISUAL_STAGE ?? "final";
  try {
    const reseller = await context.newPage();
    reseller.on("pageerror", (error) => errors.push(error.message));
    await reseller.setViewportSize({ width: 1440, height: 1000 });
    await login(reseller, username, password);
    for (const name of [
      "مشتری آزمایشی مهتاب",
      "مشتری آزمایشی آرمان",
      "مشتری آزمایشی با نام بسیار طولانی فارسی برای کنترل بازچینی در موبایل",
    ]) {
      expect(
        (await write(reseller.request, "/customers", { name })).status(),
      ).toBe(201);
    }
    await reseller.getByRole("button", { name: "تازه‌سازی داشبورد" }).click();
    await expect(
      reseller.getByRole("slider", { name: "روز نمودار" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "تازه‌سازی داشبورد" }).click();
    await expect(
      page.getByRole("slider", { name: "روز نمودار" }),
    ).toBeVisible();
    for (const [role, target] of [
      ["admin", page],
      ["reseller", reseller],
    ] as const) {
      const payload = (
        await (await target.request.get("/api/v1/dashboard?days=30")).json()
      ).data;
      await expect(
        target
          .locator(".metric-card")
          .filter({ has: target.getByText("کل مشتریان", { exact: true }) })
          .locator("strong"),
      ).toHaveText(payload.customers.toLocaleString("fa-IR"));
      if (role === "reseller") {
        expect(payload.customers).toBe(3);
        expect(payload.resellers).toBeUndefined();
        expect(payload.recent_activities).toBeUndefined();
        await expect(
          target.getByRole("heading", { name: "آخرین نمایندگان" }),
        ).toHaveCount(0);
        await expect(
          target.getByText("نمایندگی آزمایشی آبان", { exact: true }),
        ).toHaveCount(0);
        await expect(
          target.getByText("درآمد پلتفرم", { exact: true }),
        ).toHaveCount(0);
      }
      const slider = target.getByRole("slider", { name: "روز نمودار" });
      await slider.focus();
      await target.keyboard.press("Home");
      await expect(slider).toHaveValue("0");
      await expect(target.getByRole("tooltip")).toBeVisible();
      await target.keyboard.press("Escape");
      await expect(target.getByRole("tooltip")).toHaveCount(0);
      await target.keyboard.press("End");
      await expect(slider).toHaveValue("29");
      for (const days of [7, 90, 30]) {
        const response = target.waitForResponse((r) =>
          r.url().endsWith(`/dashboard?days=${days}`),
        );
        await target.getByRole("combobox", { name: "بازهٔ زمانی گزارش" }).click();
        await target.getByRole("option", { name: days === 7 ? "۷ روز گذشته" : days === 90 ? "۹۰ روز گذشته" : "۳۰ روز گذشته", exact: true }).click();
        expect((await response).status()).toBe(200);
        await expect(target.getByRole("slider")).toHaveAttribute(
          "max",
          String(days - 1),
        );
      }
      await target.getByText("مشاهدهٔ داده‌های نمودار", { exact: true }).click();
      const rows = target
        .getByRole("region", { name: "داده‌های ثبت روزانه" })
        .getByRole("row");
      await expect(rows).toHaveCount(31);
      const cell = rows.last().getByRole("cell").first();
      expect(await cell.textContent()).toBe(
        payload.growth.at(-1).customers.toLocaleString("fa-IR"),
      );
      await target.getByText("مشاهدهٔ داده‌های نمودار", { exact: true }).click();
      await target.locator("body").click({ position: { x: 10, y: 10 } });
      for (const width of [360, 390, 768, 1024, 1440]) {
        await target.setViewportSize({ width, height: 1000 });
        await target.evaluate(() => document.fonts.ready);
        const layout = await target.evaluate(() => ({
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          direction: document.documentElement.dir,
          fontLoaded: document.fonts.check('14px "Vazirmatn"'),
          bodyFont: getComputedStyle(document.body).fontFamily,
        }));
        expect(layout.scrollWidth).toBeLessThanOrEqual(width);
        expect(layout.direction).toBe("rtl");
        expect(layout.fontLoaded).toBe(true);
        await expect(
          target.getByRole("heading", { name: "روند ثبت روزانه" }),
        ).toBeVisible();
        layouts.push({ role, ...layout });
        await target.screenshot({
          path: `../docs/evidence/redesign-${stage}-${role}-${width}.png`,
          fullPage: true,
        });
      }
    }
    await reseller.emulateMedia({ reducedMotion: "reduce" });
    await reseller.setViewportSize({ width: 390, height: 844 });
    const touchSlider = reseller.getByRole("slider", { name: "روز نمودار" });
    await touchSlider.tap({ position: { x: 60, y: 22 } });
    expect(Number(await touchSlider.inputValue())).toBeLessThan(29);
    await touchSlider.focus();
    await reseller.keyboard.press("End");
    // Only failure/latency is simulated; all successful payloads come from PostgreSQL.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await reseller.route(
      "**/api/v1/dashboard?*",
      async (route) => {
        await gate;
        await route.abort();
      },
      { times: 1 },
    );
    await reseller.getByRole("button", { name: "تازه‌سازی داشبورد" }).click();
    await expect(
      reseller.getByRole("status").filter({ hasText: "در حال دریافت وضعیت" }),
    ).toBeVisible();
    await reseller.screenshot({
      path: `../docs/evidence/redesign-${stage}-loading-390.png`,
      fullPage: true,
    });
    release();
    await expect(reseller.getByRole("alert")).toContainText(
      "ارتباط برقرار نشد",
    );
    await expect(reseller.getByText("دریافت شد", { exact: true })).toHaveCount(
      0,
    );
    await reseller.screenshot({
      path: `../docs/evidence/redesign-${stage}-error-390.png`,
      fullPage: true,
    });
    await reseller
      .getByRole("button", { name: "تلاش دوباره", exact: true })
      .click();
    await expect(reseller.getByRole("slider")).toBeVisible();

    await navigate(page, "کیف پول");
    await expect(
      page.getByRole("heading", { name: "کیف پول و دفترکل", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("row")
      .filter({ hasText: "نمایندگی آزمایشی سپهر" })
      .getByRole("button", { name: /شارژ \/ تعدیل/ })
      .click();
    const walletDialog = page.getByRole("dialog");
    await walletDialog.getByLabel("مبلغ (تومان)").fill("350000");
    await walletDialog
      .getByLabel("شرح سند (الزامی)")
      .fill("شارژ آزمایشی E2E");
    await walletDialog
      .getByRole("button", { name: "ثبت شارژ", exact: true })
      .click();
    await expect(walletDialog).toBeHidden();
    await expect(page.getByText("۳۵۰٬۰۰۰ تومان").first()).toBeVisible();
    await expect(page.getByText("شارژ آزمایشی E2E")).toBeVisible();

    await navigate(page, "اکانت‌های سرویس");
    await expect(
      page.getByRole("heading", {
        name: "اکانت‌های سرویس و نگاشت",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText("اتصال سرور مرکزی در دسترس نیست")).toBeVisible();

    await navigate(page, "سفارش‌ها");
    await expect(
      page.getByRole("heading", {
        name: "سفارش‌ها و صدور اشتراک",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText("هنوز سفارشی ثبت نشده است")).toBeVisible();

    await navigate(page, "طرح‌ها");
    await expect(
      page.getByRole("heading", {
        name: "طرح‌ها و سیاست قیمت‌گذاری",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "کل طرح‌ها و دسته‌بندی" }).click();
    await page.getByRole("tab", { name: "تاریخچهٔ تغییرات قیمت" }).click();

    await navigate(page, "گزارش‌ها");
    await expect(
      page.getByRole("heading", {
        name: "گزارش‌های مالی و عملیاتی",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText("نمایندگان", { exact: false }).first()).toBeVisible();
    expect((await page.locator("body").innerText()).toLowerCase()).not.toContain("connectix");

    await navigate(page, "نمایندگان");
    await page.getByRole("tab", { name: "مشتریان نمایندگان" }).click();
    await expect(page.getByText("مشتری آزمایشی مهتاب")).toBeVisible();
    await page
      .getByRole("row")
      .filter({ hasText: "مشتری آزمایشی مهتاب" })
      .getByRole("button", { name: "مدیریت سرویس" })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("tab", { name: "طرح‌ها، سفارش‌ها و رویدادها" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    await navigate(page, "ربات تلگرام");
    await expect(
      page.getByRole("heading", {
        name: "ربات تلگرام اختصاصی",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("نمایندگی آزمایشی سپهر").first(),
    ).toBeVisible();

    await reseller.setViewportSize({ width: 1280, height: 900 });
    await navigate(reseller, "ربات تلگرام");
    await expect(
      reseller.getByRole("heading", { name: "ربات تلگرام اختصاصی", exact: true }),
    ).toBeVisible();
    await expect(reseller.getByText("حساب مدیر متصل")).toBeVisible();

    await navigate(reseller, "گزارش‌ها");
    await expect(reseller.getByText("سود خالص شما")).toBeVisible();

    await navigate(reseller, "مشتریان");
    await reseller
      .getByRole("row")
      .filter({ hasText: "مشتری آزمایشی مهتاب" })
      .getByRole("button", { name: "مدیریت سرویس" })
      .click();
    await expect(reseller.getByRole("dialog")).toBeVisible();
    await reseller.getByRole("dialog").getByRole("tab", { name: "لینک اتصال و QR کد" }).click();
    await reseller.keyboard.press("Escape");
    await expect(reseller.getByRole("dialog")).toBeHidden();

    await navigate(reseller, "کیف پول");
    await expect(reseller.getByText("۳۵۰٬۰۰۰ تومان").first()).toBeVisible();
    await expect(reseller.getByText("شارژ آزمایشی E2E")).toBeVisible();
    // Real manual-recharge workflow, including human verification and no early credit.
    const rechargePanel = reseller.getByRole("region", { name: "درخواست‌های شارژ", exact: true });
    const rechargeAmount = rechargePanel.getByLabel("مبلغ درخواست (تومان)");
    await rechargeAmount.fill("25000");
    await expect(rechargeAmount).toHaveValue("۲۵٬۰۰۰");
    await rechargePanel.getByLabel("شناسهٔ پیگیری واریز").fill("E2E-RECEIPT-REVIEW");
    await rechargePanel.getByLabel("توضیح درخواست").fill("درخواست آزمایشی مرورگر");
    await rechargePanel.getByRole("button", { name: "ثبت درخواست شارژ", exact: true }).click();
    await expect(rechargePanel.getByText(/مرجع:.*E2E-RECEIPT-REVIEW/)).toBeVisible();
    expect((await (await reseller.request.get("/api/v1/wallet")).json()).data.summary.available).toBe(350000);
    await navigate(page, "کیف پول");
    const adminRecharge = page.getByRole("region", { name: "درخواست‌های شارژ", exact: true });
    await adminRecharge.getByRole("button", { name: "بررسی و تأیید", exact: true }).click();
    const reviewDialog = page.getByRole("dialog");
    await reviewDialog.getByLabel("شرح بررسی / دلیل تصمیم").fill("رسید آزمایشی تأیید شد");
    await reviewDialog.getByRole("button", { name: "ثبت تصمیم", exact: true }).click();
    await expect(reviewDialog).toBeHidden();
    await expect(adminRecharge.getByText(/مرجع:.*تأییدشده/)).toBeVisible();
    await rechargePanel.getByRole("button", { name: "تازه‌سازی درخواست‌ها", exact: true }).click();
    await expect(rechargePanel.getByText(/مرجع:.*تأییدشده/)).toBeVisible();
    expect((await (await reseller.request.get("/api/v1/wallet")).json()).data.summary.available).toBe(375000);
    expect(await reseller.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await navigate(reseller, "نمای کلی");
    await expect(reseller.getByText("۳۷۵٬۰۰۰").first()).toBeVisible();
    expect((await reseller.locator("body").innerText()).toLowerCase()).not.toContain("connectix");

    expect(errors).toEqual([]);
    writeFileSync(
      `../docs/evidence/redesign-${stage}-layouts.json`,
      JSON.stringify(layouts, null, 2),
    );
  } finally {
    await context.close();
  }
});
