import type { SubscriptionTemplateId, TemplateDefinition } from "../types";

export const DEFAULT_TEMPLATE_ID: SubscriptionTemplateId = "obsidian-orb";

export const SUBSCRIPTION_TEMPLATE_LIST: readonly TemplateDefinition[] = [
  {
    id: "obsidian-orb",
    nameFa: "گوی ابسیدین",
    taglineFa: "دارک لوکس",
    descriptionFa: "گوی شیشه‌ای سه‌بعدی با نورپردازی حجمی و حلقهٔ ترافیک زنده",
    mode: "dark",
    themeColor: "#06090e",
    accentHex: "#10b981",
    secondaryHex: "#6ee7b7",
    surfaceHex: "#101622",
    bgHex: "#06090e",
    textHex: "#f1f5f9",
    borderHex: "rgba(255, 255, 255, 0.11)",
  },
  {
    id: "aurora-ribbon",
    nameFa: "شفق قطبی",
    taglineFa: "شیدر موجی",
    descriptionFa: "موج نوری فیروزه‌ای سه‌بعدی با عمق اتمسفریک و پنل شفاف",
    mode: "dark",
    themeColor: "#05101b",
    accentHex: "#06b6d4",
    secondaryHex: "#2dd4bf",
    surfaceHex: "#0b1a2d",
    bgHex: "#05101b",
    textHex: "#ecfeff",
    borderHex: "rgba(56, 189, 248, 0.20)",
  },
  {
    id: "cyber-tunnel",
    nameFa: "تونل نوری",
    taglineFa: "فایبر و سرعت",
    descriptionFa: "تونل نوری سه‌بعدی با چیدمان فنی تله‌متری و خطوط دقیق",
    mode: "dark",
    themeColor: "#05070b",
    accentHex: "#38bdf8",
    secondaryHex: "#22c55e",
    surfaceHex: "#0c111a",
    bgHex: "#05070b",
    textHex: "#f8fafc",
    borderHex: "rgba(56, 189, 248, 0.24)",
  },
  {
    id: "porcelain-prism",
    nameFa: "منشور روشن",
    taglineFa: "روشن مینیمال",
    descriptionFa: "فضای روشن و آرام اپلی با کریستال شیشه‌ای سه‌بعدی و خوانایی بالا",
    mode: "light",
    themeColor: "#f6f7f5",
    accentHex: "#0f766e",
    secondaryHex: "#2563eb",
    surfaceHex: "#ffffff",
    bgHex: "#f6f7f5",
    textHex: "#0f172a",
    borderHex: "rgba(15, 23, 42, 0.11)",
  },
  {
    id: "solar-ring",
    nameFa: "مدار طلایی",
    taglineFa: "کارت VIP",
    descriptionFa: "ژیروسکوپ فلزی طلایی سه‌محوره با قاب کارت اختصاصی VIP",
    mode: "dark",
    themeColor: "#0d0a07",
    accentHex: "#e5a93c",
    secondaryHex: "#f5d487",
    surfaceHex: "#18130d",
    bgHex: "#0d0a07",
    textHex: "#fef6e4",
    borderHex: "rgba(229, 169, 60, 0.24)",
  },
] as const;

export const TEMPLATE_BY_ID: Record<SubscriptionTemplateId, TemplateDefinition> =
  Object.fromEntries(
    SUBSCRIPTION_TEMPLATE_LIST.map((tpl) => [tpl.id, tpl]),
  ) as Record<SubscriptionTemplateId, TemplateDefinition>;

export function resolveTemplateId(value: unknown): SubscriptionTemplateId {
  const key = String(value ?? "").trim().toLowerCase() as SubscriptionTemplateId;
  return key in TEMPLATE_BY_ID ? key : DEFAULT_TEMPLATE_ID;
}
