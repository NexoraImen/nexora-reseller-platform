export type SubscriptionTemplateId =
  | "obsidian-orb"
  | "aurora-ribbon"
  | "cyber-tunnel"
  | "porcelain-prism"
  | "solar-ring";

export type SubscriptionStatus =
  | "active"
  | "ready"
  | "warning"
  | "expired"
  | "unavailable";

export interface SubscriptionTraffic {
  used_gb: number | null;
  total_gb: number | null;
  remaining_gb: number | null;
  remaining_percent: number | null;
  is_unlimited: boolean;
}

export interface SubscriptionTime {
  expire_at: string | null;
  activated_at: string | null;
  days_remaining: number | null;
}

export interface SubscriptionPlan {
  title: string | null;
  count_of_devices: number | null;
}

export interface SubscriptionPageData {
  brand: string;
  template: SubscriptionTemplateId;
  subscription_url: string;
  raw_url: string;
  qr_svg_data_uri: string;
  support_username: string;
  status: SubscriptionStatus;
  traffic: SubscriptionTraffic;
  time: SubscriptionTime;
  plan: SubscriptionPlan;
}

export type ClientPlatform = "ios" | "android" | "desktop";

export interface AppConnectItem {
  id: string;
  name: string;
  caption: string;
  buildHref: (subscriptionUrl: string, brand: string) => string;
  fallbackHint: string;
}

export interface TemplateDefinition {
  id: SubscriptionTemplateId;
  nameFa: string;
  taglineFa: string;
  descriptionFa: string;
  mode: "dark" | "light";
  themeColor: string;
  accentHex: string;
  secondaryHex: string;
  surfaceHex: string;
  bgHex: string;
  textHex: string;
  borderHex: string;
}
