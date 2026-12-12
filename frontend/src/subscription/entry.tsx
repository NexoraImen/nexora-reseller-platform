import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/subscription.css";
import { SubscriptionApp } from "./SubscriptionApp";
import { resolveTemplateId } from "./templates/registry";
import type { SubscriptionPageData } from "./types";

function readEmbeddedPayload(): SubscriptionPageData {
  const el = document.getElementById("sub-data");
  if (el?.textContent) {
    try {
      const parsed = JSON.parse(el.textContent) as Partial<SubscriptionPageData>;
      return {
        brand: String(parsed.brand || "VIP"),
        template: resolveTemplateId(parsed.template),
        subscription_url: String(parsed.subscription_url || window.location.href),
        raw_url: String(parsed.raw_url || `${window.location.href}?raw=1`),
        qr_svg_data_uri: String(parsed.qr_svg_data_uri || ""),
        support_username: String(parsed.support_username || ""),
        status: parsed.status ?? "unavailable",
        traffic: {
          used_gb: parsed.traffic?.used_gb ?? null,
          total_gb: parsed.traffic?.total_gb ?? null,
          remaining_gb: parsed.traffic?.remaining_gb ?? null,
          remaining_percent: parsed.traffic?.remaining_percent ?? null,
          is_unlimited: Boolean(parsed.traffic?.is_unlimited),
        },
        time: {
          expire_at: parsed.time?.expire_at ?? null,
          activated_at: parsed.time?.activated_at ?? null,
          days_remaining: parsed.time?.days_remaining ?? null,
        },
        plan: {
          title: parsed.plan?.title ?? null,
          count_of_devices: parsed.plan?.count_of_devices ?? null,
        },
      };
    } catch {
      // Fall through to safe minimal fallback
    }
  }

  return {
    brand: document.title || "VIP",
    template: "obsidian-orb",
    subscription_url: window.location.href,
    raw_url: `${window.location.href}?raw=1`,
    qr_svg_data_uri: "",
    support_username: "",
    status: "unavailable",
    traffic: {
      used_gb: null,
      total_gb: null,
      remaining_gb: null,
      remaining_percent: null,
      is_unlimited: false,
    },
    time: {
      expire_at: null,
      activated_at: null,
      days_remaining: null,
    },
    plan: {
      title: null,
      count_of_devices: null,
    },
  };
}

const rootEl = document.getElementById("sub-root");
if (rootEl) {
  const payload = readEmbeddedPayload();
  createRoot(rootEl).render(
    <StrictMode>
      <SubscriptionApp data={payload} />
    </StrictMode>,
  );
}
