import type { AppConnectItem, ClientPlatform, SubscriptionStatus } from "../types";

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function faDigits(value: string | number): string {
  return String(value).replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

export function formatGb(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "نامشخص";
  }
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(rounded < 10 ? 2 : 1).replace(/\.?0+$/, "");
  return `${faDigits(text)} گیگابایت`;
}

export function formatGbShort(value: number | null | undefined): { num: string; unit: string } {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { num: "نامشخص", unit: "" };
  }
  if (value > 0 && value < 0.1) {
    const mb = Math.round(value * 1024);
    return { num: faDigits(mb), unit: "مگابایت" };
  }
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(rounded < 10 ? 2 : 1).replace(/\.?0+$/, "");
  return { num: faDigits(text), unit: "گیگابایت" };
}

export function formatPersianDate(isoValue: string | null | undefined): string {
  if (!isoValue) return "نامشخص";
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return "نامشخص";
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      calendar: "persian",
    }).format(dt);
  } catch {
    return dt.toLocaleDateString("fa-IR");
  }
}

export function formatPersianDateCompact(isoValue: string | null | undefined): string {
  if (!isoValue) return "نامشخص";
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return "نامشخص";
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      calendar: "persian",
    }).format(dt);
  } catch {
    return dt.toLocaleDateString("fa-IR");
  }
}

export function statusMeta(status: SubscriptionStatus): {
  label: string;
  summary: string;
  tone: "ok" | "info" | "warn" | "danger" | "muted";
} {
  switch (status) {
    case "active":
      return {
        label: "اشتراک فعال",
        summary: "سرویس متصل و آمادهٔ استفاده است",
        tone: "ok",
      };
    case "ready":
      return {
        label: "آمادهٔ اولین اتصال",
        summary: "زمان اعتبار از لحظهٔ اولین اتصال شما محاسبه می‌شود",
        tone: "info",
      };
    case "warning":
      return {
        label: "نزدیک انقضا یا حجم کم",
        summary: "برای جلوگیری از قطع سرویس، تمدید را در نظر بگیرید",
        tone: "warn",
      };
    case "expired":
      return {
        label: "منقضی یا غیرفعال",
        summary: "حجم یا اعتبار این اشتراک به پایان رسیده است",
        tone: "danger",
      };
    default:
      return {
        label: "در انتظار همگام‌سازی",
        summary: "لینک اتصال شما آماده است؛ جزئیات مصرف موقتاً در دسترس نیست",
        tone: "muted",
      };
  }
}

export function detectClientPlatform(): ClientPlatform {
  if (typeof navigator === "undefined") return "ios";
  const ua = (navigator.userAgent || "").toLowerCase();
  const maxTouch = typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0;
  if (/iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && maxTouch > 1)) {
    return "ios";
  }
  if (ua.includes("android")) {
    return "android";
  }
  return "desktop";
}

function toBase64UrlSafe(input: string): string {
  try {
    const bytes = new TextEncoder().encode(input);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    return btoa(unescape(encodeURIComponent(input)));
  }
}

export const PLATFORM_APPS: Record<ClientPlatform, readonly AppConnectItem[]> = {
  ios: [
    {
      id: "streisand",
      name: "Streisand",
      caption: "پیشنهادی آیفون و آیپد",
      buildHref: (url, brand) =>
        `streisand://import/${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در Streisand روی + بزنید و Import from Clipboard را انتخاب کنید.",
    },
    {
      id: "happ-ios",
      name: "Happ",
      caption: "سریع و سبک برای iOS",
      buildHref: (url) => `happ://add/${encodeURIComponent(url)}`,
      fallbackHint: "در Happ روی + بزنید و Paste from Clipboard را انتخاب کنید.",
    },
    {
      id: "hiddify-ios",
      name: "Hiddify",
      caption: "رابط فارسی و هوشمند",
      buildHref: (url, brand) =>
        `hiddify://import/${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در Hiddify گزینهٔ «پروفایل جدید» و سپس «افزودن از کلیپ‌بورد» را بزنید.",
    },
    {
      id: "shadowrocket",
      name: "Shadowrocket",
      caption: "کلاینت حرفه‌ای iOS",
      buildHref: (url, brand) =>
        `sub://${toBase64UrlSafe(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در Shadowrocket نوع Subscribe را انتخاب و لینک کپی‌شده را جای‌گذاری کنید.",
    },
  ],
  android: [
    {
      id: "v2rayng",
      name: "v2rayNG",
      caption: "پیشنهادی اندروید",
      buildHref: (url, brand) =>
        `v2rayng://install-config?url=${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در v2rayNG از منوی سه‌خط، بخش «گروه اشتراک» را باز کرده و لینک را اضافه کنید.",
    },
    {
      id: "hiddify-android",
      name: "Hiddify",
      caption: "رابط فارسی و هوشمند",
      buildHref: (url, brand) =>
        `hiddify://import/${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در Hiddify روی + بزنید و «افزودن از کلیپ‌بورد» را انتخاب کنید.",
    },
    {
      id: "happ-android",
      name: "Happ",
      caption: "اتصال سریع و پایدار",
      buildHref: (url) => `happ://add/${encodeURIComponent(url)}`,
      fallbackHint: "در Happ لینک کپی‌شده را از بخش افزودن اشتراک جای‌گذاری کنید.",
    },
    {
      id: "nekobox",
      name: "NekoBox",
      caption: "کلاینت پیشرفته اندروید",
      buildHref: (url, brand) =>
        `sn://subscription?url=${encodeURIComponent(url)}&name=${encodeURIComponent(brand)}`,
      fallbackHint: "در NekoBox یک گروه جدید با نوع Subscription بسازید و لینک را وارد کنید.",
    },
  ],
  desktop: [
    {
      id: "hiddify-desktop",
      name: "Hiddify",
      caption: "ویندوز، مک و لینوکس",
      buildHref: (url, brand) =>
        `hiddify://import/${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "لینک را کپی کرده و در Hiddify گزینهٔ افزودن از کلیپ‌بورد را بزنید.",
    },
    {
      id: "v2rayn",
      name: "v2rayN",
      caption: "پیشنهادی ویندوز",
      buildHref: (url, brand) =>
        `v2rayn://install-config?url=${encodeURIComponent(url)}#${encodeURIComponent(brand)}`,
      fallbackHint: "در v2rayN کلید Ctrl+V را بزنید یا از منوی Subscription لینک را اضافه کنید.",
    },
    {
      id: "happ-desktop",
      name: "Happ Desktop",
      caption: "ویندوز و مک‌او‌اس",
      buildHref: (url) => `happ://add/${encodeURIComponent(url)}`,
      fallbackHint: "در Happ Desktop روی افزودن اشتراک کلیک و لینک کپی‌شده را وارد کنید.",
    },
  ],
};

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for Safari / restricted WebViews
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "-9999px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
