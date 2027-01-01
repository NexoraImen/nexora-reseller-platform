import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Filter,
  Globe2,
  Lock,
  Radar,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
} from "lucide-react";
import {
  api,
  digits,
  normalizeDigits,
  type CountryCatalogItem,
  type ScannedNodeItem,
  type ScannedNodesPayload,
  type SubscriptionFilterConfig,
} from "./api";
import { errorText, Field } from "./shared-ui";
import { StatusBanner, ToggleSwitch } from "./ui-primitives";

export const DEFAULT_SUBSCRIPTION_FILTER: SubscriptionFilterConfig = {
  enabled: false,
  mode: "all",
  countries: [],
  country_order: [],
  protocols: [],
  include_keywords: [],
  exclude_keywords: [],
  only_healthy: false,
  max_nodes: 0,
  lock_resellers: false,
  remark_template: "",
  country_names: {},
  guard_enabled: false,
  guard_hwid_enabled: true,
  guard_ip_lock_enabled: true,
  guard_ip_match_mode: "exact",
  guard_auto_suspend_on_violation: false,
  guard_default_max_devices: 1,
  guard_happ_only: false,
  happ_hide_settings: true,
  happ_announce: "",
  public_sub_base_url: "",
};

const COUNTRY_EN_FALLBACK: Record<string, string> = {
  DE: "Germany",
  IT: "Italy",
  NL: "Netherlands",
  FI: "Finland",
  TR: "Turkey",
  FR: "France",
  SE: "Sweden",
  CH: "Switzerland",
  AT: "Austria",
  GB: "UK",
  US: "USA",
  CA: "Canada",
  PL: "Poland",
  ES: "Spain",
  AE: "UAE",
  SG: "Singapore",
  JP: "Japan",
  RU: "Russia",
  RO: "Romania",
  BG: "Bulgaria",
  CZ: "Czechia",
  IE: "Ireland",
  NO: "Norway",
  UA: "Ukraine",
  HK: "HongKong",
  OTHER: "Global",
};

const NAMING_TOKENS: { token: string; label: string }[] = [
  { token: "{code}", label: "کد کشور (DE)" },
  { token: "{flag}", label: "پرچم (🇩🇪)" },
  { token: "{country}", label: "نام فارسی (آلمان)" },
  { token: "{country_en}", label: "نام انگلیسی (Germany)" },
  { token: "{brand}", label: "نام برند" },
  { token: "{num}", label: "شماره در کشور (1,2)" },
  { token: "{proto}", label: "پروتکل (VLESS)" },
];

const NAMING_PRESETS: { label: string; template: string }[] = [
  { label: "DE-Vpn-Brand1", template: "{code}-Vpn-{brand}{num}" },
  { label: "🇩🇪 DE-Brand-1", template: "{flag} {code}-{brand}-{num}" },
  { label: "🇩🇪 آلمان | Brand 1", template: "{flag} {country} | {brand} {num}" },
  { label: "پیش‌فرض (نام اصلی)", template: "" },
];

const FALLBACK_CATALOG: CountryCatalogItem[] = [
  { code: "DE", name_fa: "آلمان", flag: "🇩🇪" },
  { code: "IT", name_fa: "ایتالیا", flag: "🇮🇹" },
  { code: "NL", name_fa: "هلند", flag: "🇳🇱" },
  { code: "FI", name_fa: "فنلاند", flag: "🇫🇮" },
  { code: "TR", name_fa: "ترکیه", flag: "🇹🇷" },
  { code: "FR", name_fa: "فرانسه", flag: "🇫🇷" },
  { code: "SE", name_fa: "سوئد", flag: "🇸🇪" },
  { code: "CH", name_fa: "سوئیس", flag: "🇨🇭" },
  { code: "AT", name_fa: "اتریش", flag: "🇦🇹" },
  { code: "GB", name_fa: "انگلیس", flag: "🇬🇧" },
  { code: "US", name_fa: "آمریکا", flag: "🇺🇸" },
  { code: "AE", name_fa: "امارات", flag: "🇦🇪" },
];

const POPULAR_CODES = new Set([
  "DE",
  "IT",
  "NL",
  "FI",
  "TR",
  "FR",
  "SE",
  "CH",
  "AT",
  "GB",
  "US",
  "AE",
]);

const PROTOCOL_LABELS: Record<string, string> = {
  vless: "VLESS",
  hysteria2: "Hysteria2",
  trojan: "Trojan",
  vmess: "VMess",
  tuic: "TUIC",
  ss: "Shadowsocks",
  wireguard: "WireGuard",
};

export function normalizeFilterState(
  raw?: Partial<SubscriptionFilterConfig> | null,
): SubscriptionFilterConfig {
  if (!raw) return { ...DEFAULT_SUBSCRIPTION_FILTER };
  return {
    enabled: Boolean(raw.enabled),
    mode:
      raw.mode === "allow" || raw.mode === "block" || raw.mode === "all"
        ? raw.mode
        : "all",
    countries: Array.isArray(raw.countries) ? [...raw.countries] : [],
    country_order: Array.isArray(raw.country_order) ? [...raw.country_order] : [],
    protocols: Array.isArray(raw.protocols) ? [...raw.protocols] : [],
    include_keywords: Array.isArray(raw.include_keywords) ? [...raw.include_keywords] : [],
    exclude_keywords: Array.isArray(raw.exclude_keywords) ? [...raw.exclude_keywords] : [],
    only_healthy: Boolean(raw.only_healthy),
    max_nodes: Number.isFinite(Number(raw.max_nodes))
      ? Math.max(0, Math.min(50, Math.trunc(Number(raw.max_nodes))))
      : 0,
    lock_resellers: Boolean(raw.lock_resellers),
    remark_template: typeof raw.remark_template === "string" ? raw.remark_template : "",
    country_names:
      raw.country_names && typeof raw.country_names === "object"
        ? { ...raw.country_names }
        : {},
    guard_enabled: Boolean(raw.guard_enabled),
    guard_hwid_enabled: raw.guard_hwid_enabled !== false,
    guard_ip_lock_enabled: raw.guard_ip_lock_enabled !== false,
    guard_ip_match_mode: raw.guard_ip_match_mode === "subnet24" ? "subnet24" : "exact",
    guard_auto_suspend_on_violation: Boolean(raw.guard_auto_suspend_on_violation),
    guard_default_max_devices: Number.isFinite(Number(raw.guard_default_max_devices))
      ? Math.max(1, Math.min(20, Math.trunc(Number(raw.guard_default_max_devices))))
      : 1,
    guard_happ_only: Boolean(raw.guard_happ_only),
    happ_hide_settings: raw.happ_hide_settings !== false,
    happ_announce: typeof raw.happ_announce === "string" ? raw.happ_announce : "",
    public_sub_base_url:
      typeof raw.public_sub_base_url === "string" ? raw.public_sub_base_url : "",
  };
}

function formatPreviewNodeName(
  node: Pick<ScannedNodeItem, "clean_remark" | "country" | "country_fa" | "flag" | "protocol">,
  cfg: SubscriptionFilterConfig,
  brand: string,
  countryNum: number,
  globalIndex: number,
  countryTotal: number,
  catalogByCode: Map<string, CountryCatalogItem>,
): string {
  const code = (node.country || "OTHER").toUpperCase();
  const countryNames = cfg.country_names ?? {};
  const pattern = (countryNames[code] || cfg.remark_template || "").trim();
  if (!pattern) return node.clean_remark;

  const entry = catalogByCode.get(code);
  const cleanBrand = brand.trim() || "Bestvip";
  const protoUpper = (node.protocol || "vless").toUpperCase();
  const protoShort = protoUpper === "HYSTERIA2" ? "HY2" : protoUpper;

  const tokens: Record<string, string> = {
    "{flag}": node.flag || entry?.flag || "🌐",
    "{code}": code === "OTHER" ? "GL" : code,
    "{country}": node.country_fa || entry?.name_fa || "سایر",
    "{country_en}": entry?.name_en || COUNTRY_EN_FALLBACK[code] || "Global",
    "{brand}": cleanBrand,
    "{proto}": protoShort,
    "{num}": String(countryNum),
    "{index}": String(globalIndex),
    "{orig}": node.clean_remark,
  };

  const hasExplicitNum = pattern.includes("{num}") || pattern.includes("{index}");
  let rendered = pattern;
  for (const [token, val] of Object.entries(tokens)) {
    if (rendered.includes(token)) {
      rendered = rendered.split(token).join(val);
    }
  }
  rendered = rendered.replace(/\s+/g, " ").trim();
  if (!rendered) return node.clean_remark;

  if (!hasExplicitNum && countryTotal > 1) {
    const lastChar = rendered[rendered.length - 1];
    if (/[A-Za-z]/.test(lastChar) && !rendered.includes(" ")) {
      rendered = `${rendered}${countryNum}`;
    } else {
      rendered = `${rendered} ${countryNum}`;
    }
  }
  return rendered.slice(0, 96);
}

function parseKeywordsInput(text: string): string[] {
  return text
    .split(/[,،\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function simulateFilter(
  nodes: ScannedNodeItem[],
  cfg: SubscriptionFilterConfig,
): { delivered: ScannedNodeItem[]; failSafe: boolean } {
  if (!cfg.enabled || nodes.length === 0) {
    return { delivered: nodes, failSafe: false };
  }

  const countriesSet = new Set(cfg.countries.map((c) => c.toUpperCase()));
  const protocolsSet = new Set(cfg.protocols.map((p) => p.toLowerCase()));
  const includeKw = cfg.include_keywords.map((k) => k.toLowerCase()).filter(Boolean);
  const excludeKw = cfg.exclude_keywords.map((k) => k.toLowerCase()).filter(Boolean);

  let matched = nodes.filter((node) => {
    const code = node.country.toUpperCase();
    if (cfg.mode === "allow" && countriesSet.size > 0 && !countriesSet.has(code)) {
      return false;
    }
    if (cfg.mode === "block" && countriesSet.size > 0 && countriesSet.has(code)) {
      return false;
    }
    if (protocolsSet.size > 0 && !protocolsSet.has(node.protocol.toLowerCase())) {
      return false;
    }
    const remarkLow = node.clean_remark.toLowerCase();
    if (includeKw.length > 0 && !includeKw.some((kw) => remarkLow.includes(kw))) {
      return false;
    }
    if (excludeKw.length > 0 && excludeKw.some((kw) => remarkLow.includes(kw))) {
      return false;
    }
    if (cfg.only_healthy && node.healthy === false) {
      return false;
    }
    return true;
  });

  let failSafe = false;
  if (matched.length === 0) {
    failSafe = true;
    matched = [...nodes];
  }

  if (cfg.country_order.length > 0) {
    const orderIndex = new Map(
      cfg.country_order.map((code, idx) => [code.toUpperCase(), idx]),
    );
    matched = [...matched].sort((a, b) => {
      const ia = orderIndex.get(a.country.toUpperCase()) ?? 999;
      const ib = orderIndex.get(b.country.toUpperCase()) ?? 999;
      return ia - ib;
    });
  }

  if (cfg.max_nodes > 0 && matched.length > cfg.max_nodes) {
    matched = matched.slice(0, cfg.max_nodes);
  }

  return { delivered: matched, failSafe };
}

export function SubscriptionFilterEditor({
  value,
  onChange,
  isAdmin,
  globalFilterLocked = false,
  globalFilter,
  effectiveSource,
  countryCatalog,
  supportedProtocols,
  brandLabel = "Bestvip",
  compact = false,
}: {
  value: SubscriptionFilterConfig;
  onChange: (next: SubscriptionFilterConfig) => void;
  isAdmin: boolean;
  globalFilterLocked?: boolean;
  globalFilter?: SubscriptionFilterConfig | null;
  effectiveSource?: "global_locked" | "reseller" | "global_default" | "none";
  countryCatalog?: CountryCatalogItem[];
  supportedProtocols?: string[];
  brandLabel?: string;
  compact?: boolean;
}) {
  const [scan, setScan] = useState<ScannedNodesPayload | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [showPerCountryNames, setShowPerCountryNames] = useState(
    () => Object.keys(value.country_names ?? {}).length > 0,
  );
  const [showAdvanced, setShowAdvanced] = useState(
    () =>
      value.protocols.length > 0 ||
      value.include_keywords.length > 0 ||
      value.exclude_keywords.length > 0 ||
      value.max_nodes > 0,
  );
  const [includeText, setIncludeText] = useState(() => value.include_keywords.join("، "));
  const [excludeText, setExcludeText] = useState(() => value.exclude_keywords.join("، "));
  const [maxDevicesDraft, setMaxDevicesDraft] = useState(() =>
    String(value.guard_default_max_devices ?? 1),
  );
  const [maxNodesDraft, setMaxNodesDraft] = useState(() => String(value.max_nodes ?? 0));
  const [workerCopied, setWorkerCopied] = useState(false);

  const originHost =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://panel.yourdomain.com";
  const workerScript = useMemo(
    () =>
      `export default {\n  async fetch(request) {\n    const url = new URL(request.url);\n    if (!url.pathname.startsWith("/sub/") && !url.pathname.startsWith("/sub-assets/")) {\n      return new Response("Not Found", { status: 404 });\n    }\n    const target = new URL(url.pathname + url.search, "${originHost}");\n    const headers = new Headers(request.headers);\n    headers.set("Host", target.host);\n    return fetch(new Request(target.toString(), { method: request.method, headers, redirect: "follow" }));\n  },\n};`,
    [originHost],
  );

  function copyWorkerScript() {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(workerScript).then(() => {
      setWorkerCopied(true);
      window.setTimeout(() => setWorkerCopied(false), 2200);
    });
  }

  useEffect(() => {
    const parsed = parseKeywordsInput(includeText);
    if (parsed.join("|") !== value.include_keywords.join("|")) {
      setIncludeText(value.include_keywords.join("، "));
    }
  }, [value.include_keywords]);

  useEffect(() => {
    const parsed = parseKeywordsInput(excludeText);
    if (parsed.join("|") !== value.exclude_keywords.join("|")) {
      setExcludeText(value.exclude_keywords.join("، "));
    }
  }, [value.exclude_keywords]);

  useEffect(() => {
    setMaxDevicesDraft(String(value.guard_default_max_devices ?? 1));
  }, [value.guard_default_max_devices]);

  useEffect(() => {
    setMaxNodesDraft(String(value.max_nodes ?? 0));
  }, [value.max_nodes]);

  const lockedForUser = !isAdmin && globalFilterLocked;
  const catalog = countryCatalog && countryCatalog.length > 0 ? countryCatalog : FALLBACK_CATALOG;
  const protocols =
    supportedProtocols && supportedProtocols.length > 0
      ? supportedProtocols
      : Object.keys(PROTOCOL_LABELS);

  const catalogByCode = useMemo(() => {
    const map = new Map<string, CountryCatalogItem>();
    for (const item of catalog) map.set(item.code.toUpperCase(), item);
    return map;
  }, [catalog]);

  const scannedByCode = useMemo(() => {
    const map = new Map<string, { total: number; healthy: number }>();
    for (const item of scan?.countries ?? []) {
      map.set(item.code.toUpperCase(), { total: item.total, healthy: item.healthy });
    }
    return map;
  }, [scan]);

  const scannedProtoCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of scan?.protocols ?? []) {
      map.set(item.id.toLowerCase(), item.count);
    }
    return map;
  }, [scan]);

  const visibleCountries = useMemo(() => {
    const selectedSet = new Set(value.countries.map((c) => c.toUpperCase()));
    const scannedCodes = new Set(scannedByCode.keys());
    const merged: CountryCatalogItem[] = [];
    const seen = new Set<string>();

    // 1. Scanned countries first (sorted by count descending)
    for (const item of scan?.countries ?? []) {
      const code = item.code.toUpperCase();
      if (code === "OTHER" || seen.has(code)) continue;
      seen.add(code);
      merged.push(
        catalogByCode.get(code) ?? { code, name_fa: item.name_fa, flag: item.flag },
      );
    }

    // 2. Currently selected or popular countries (or full catalog if expanded)
    for (const item of catalog) {
      const code = item.code.toUpperCase();
      if (seen.has(code)) continue;
      if (showAllCountries || selectedSet.has(code) || POPULAR_CODES.has(code) || scannedCodes.has(code)) {
        seen.add(code);
        merged.push(item);
      }
    }
    return merged;
  }, [catalog, catalogByCode, scan, scannedByCode, showAllCountries, value.countries]);

  const preview = useMemo(() => {
    if (!scan?.has_sample) return null;
    const activeCfg = lockedForUser && globalFilter ? globalFilter : value;
    const result = simulateFilter(scan.nodes, activeCfg);
    const totals = new Map<string, number>();
    for (const n of result.delivered) {
      const code = n.country.toUpperCase();
      totals.set(code, (totals.get(code) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    const named = result.delivered.map((n, idx) => {
      const code = n.country.toUpperCase();
      const num = (seen.get(code) ?? 0) + 1;
      seen.set(code, num);
      return {
        ...n,
        rendered_remark: formatPreviewNodeName(
          n,
          activeCfg,
          brandLabel,
          num,
          idx + 1,
          totals.get(code) ?? 1,
          catalogByCode,
        ),
      };
    });
    return { delivered: named, failSafe: result.failSafe };
  }, [scan, lockedForUser, globalFilter, value, brandLabel, catalogByCode]);

  const sampleNamingPreviews = useMemo(() => {
    const activeCfg = lockedForUser && globalFilter ? globalFilter : value;
    const sampleNodes: Pick<
      ScannedNodeItem,
      "clean_remark" | "country" | "country_fa" | "flag" | "protocol"
    >[] = [
      {
        clean_remark: `${brandLabel} | 🇩🇪 آلمان 1`,
        country: "DE",
        country_fa: "آلمان",
        flag: "🇩🇪",
        protocol: "vless",
      },
      {
        clean_remark: `${brandLabel} | 🇩🇪 آلمان 2`,
        country: "DE",
        country_fa: "آلمان",
        flag: "🇩🇪",
        protocol: "vless",
      },
      {
        clean_remark: `${brandLabel} | 🇮🇹 ایتالیا 1`,
        country: "IT",
        country_fa: "ایتالیا",
        flag: "🇮🇹",
        protocol: "vless",
      },
    ];
    const totals = new Map<string, number>([
      ["DE", 2],
      ["IT", 1],
    ]);
    const seen = new Map<string, number>();
    return sampleNodes.map((n, idx) => {
      const num = (seen.get(n.country) ?? 0) + 1;
      seen.set(n.country, num);
      return formatPreviewNodeName(
        n,
        activeCfg,
        brandLabel,
        num,
        idx + 1,
        totals.get(n.country) ?? 1,
        catalogByCode,
      );
    });
  }, [lockedForUser, globalFilter, value, brandLabel, catalogByCode]);

  function updateCountryName(code: string, nameVal: string) {
    if (lockedForUser) return;
    const next = { ...(value.country_names ?? {}) };
    if (nameVal.trim()) {
      next[code] = nameVal;
    } else {
      delete next[code];
    }
    update({ country_names: next });
  }

  async function runScan(forceRefresh: boolean) {
    if (scanning) return;
    setScanning(true);
    setScanError("");
    try {
      const res = await api<{ data: ScannedNodesPayload }>("/branding/scan-nodes", "POST", {
        probe_health: true,
        force_refresh: forceRefresh,
      });
      setScan(res.data);
    } catch (err) {
      setScanError(errorText(err));
    } finally {
      setScanning(false);
    }
  }

  function update(patch: Partial<SubscriptionFilterConfig>) {
    if (lockedForUser) return;
    onChange({ ...value, ...patch });
  }

  function toggleCountry(code: string) {
    if (lockedForUser) return;
    const upper = code.toUpperCase();
    const exists = value.countries.includes(upper);
    const nextCountries = exists
      ? value.countries.filter((c) => c !== upper)
      : [...value.countries, upper];
    let nextOrder = value.country_order.filter((c) =>
      value.mode === "allow" ? nextCountries.includes(c) : true,
    );
    if (!exists && value.mode === "allow" && !nextOrder.includes(upper)) {
      nextOrder = [...nextOrder, upper];
    }
    update({
      enabled: true,
      mode: value.mode === "all" ? "allow" : value.mode,
      countries: nextCountries,
      country_order: nextOrder,
    });
  }

  function moveCountryOrder(code: string, delta: -1 | 1) {
    if (lockedForUser) return;
    const base =
      value.country_order.length > 0 ? [...value.country_order] : [...value.countries];
    for (const c of value.countries) {
      if (!base.includes(c)) base.push(c);
    }
    const idx = base.indexOf(code);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= base.length) return;
    const copy = [...base];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    update({ country_order: copy });
  }

  function toggleProtocol(proto: string) {
    if (lockedForUser) return;
    const low = proto.toLowerCase();
    const next = value.protocols.includes(low)
      ? value.protocols.filter((p) => p !== low)
      : [...value.protocols, low];
    update({ enabled: true, protocols: next });
  }

  function applyPreset(kind: "de_it" | "block_tr_us" | "reset") {
    if (lockedForUser) return;
    if (kind === "de_it") {
      setIncludeText("");
      setExcludeText("");
      onChange({
        ...value,
        enabled: true,
        mode: "allow",
        countries: ["DE", "IT"],
        country_order: ["DE", "IT"],
        only_healthy: true,
        include_keywords: [],
        exclude_keywords: [],
      });
    } else if (kind === "block_tr_us") {
      onChange({
        ...value,
        enabled: true,
        mode: "block",
        countries: ["TR", "US"],
        country_order: [],
      });
    } else {
      setIncludeText("");
      setExcludeText("");
      onChange({
        ...DEFAULT_SUBSCRIPTION_FILTER,
        lock_resellers: isAdmin ? false : undefined,
      });
    }
  }

  const orderedSelectedCountries = useMemo(() => {
    if (value.mode !== "allow" || value.countries.length === 0) return [];
    const base = value.country_order.filter((c) => value.countries.includes(c));
    for (const c of value.countries) {
      if (!base.includes(c)) base.push(c);
    }
    return base;
  }, [value.mode, value.countries, value.country_order]);

  return (
    <div className={`grid min-w-0 grid-cols-1 ${compact ? "gap-3" : "gap-3.5"}`}>
      {lockedForUser && (
        <StatusBanner tone="warning" className="text-xs">
          <div className="grid gap-1">
            <strong className="flex items-center gap-1.5 text-foreground">
              <Lock size={14} aria-hidden="true" />
              فیلتر سرورها توسط مدیر سامانه قفل شده است
            </strong>
            <span>
              در حال حاضر سیاست سراسری مدیر روی تمام لینک‌های اشتراک اعمال می‌شود
              {globalFilter && globalFilter.countries.length > 0
                ? ` (${globalFilter.mode === "allow" ? "فقط" : "به‌جز"}: ${globalFilter.countries
                    .map((c) => catalogByCode.get(c)?.name_fa || c)
                    .join("، ")})`
                : ""}
              . برای تغییر، با مدیر سامانه هماهنگ کنید.
            </span>
          </div>
        </StatusBanner>
      )}

      {!isAdmin && !lockedForUser && !value.enabled && effectiveSource === "global_default" && (
        <StatusBanner tone="warning" className="text-xs">
          <span>
            در حال حاضر تنظیم پیش‌فرض مدیر روی لینک‌های شما اعمال می‌شود. با فعال‌کردن کلید زیر
            می‌توانید فیلتر اختصاصی نمایندگی خودتان را تنظیم کنید.
          </span>
        </StatusBanner>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-control border border-border bg-surface p-3">
        <div className="min-w-0 flex-1">
          <strong className="flex items-center gap-1.5 text-[13.5px] font-bold text-foreground">
            <Filter size={15} className="text-accent-ink" aria-hidden="true" />
            فیلتر و کاستومایز سرورهای سابسکریپشن V2Ray
          </strong>
          <p className="m-0 mt-0.5 text-xs leading-5 text-muted">
            انتخاب کنید کدام کشورها و سرورهای وصل در اپلیکیشن V2Ray مشتری نمایش داده شوند.
          </p>
        </div>
        <ToggleSwitch
          checked={value.enabled}
          onChange={(checked) => update({ enabled: checked })}
          disabled={lockedForUser}
          label="فعال‌سازی فیلتر ساب"
        />
      </div>

      {isAdmin && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-control border border-border bg-surface p-3">
          <div className="min-w-0 flex-1">
            <strong className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
              <Lock size={14} className="text-warning" aria-hidden="true" />
              قفل‌کردن فیلتر سراسری برای همهٔ نمایندگان
            </strong>
            <p className="m-0 mt-0.5 text-[11.5px] leading-5 text-muted">
              اگر فعال باشد، همهٔ نمایندگان همین فیلتر را دریافت می‌کنند و اجازهٔ تغییر آن را نخواهند
              داشت. در غیر این صورت، هر نماینده می‌تواند فیلتر اختصاصی خودش را بسازد.
            </p>
          </div>
          <ToggleSwitch
            checked={Boolean(value.lock_resellers)}
            onChange={(checked) =>
              update({
                lock_resellers: checked,
                enabled: checked ? true : value.enabled,
              })
            }
            disabled={
              !value.enabled &&
              !value.lock_resellers &&
              !value.guard_enabled &&
              !(value.remark_template ?? "").trim() &&
              Object.keys(value.country_names ?? {}).length === 0
            }
            label="قفل‌کردن برای نمایندگان"
          />
        </div>
      )}

      {/* Live Upstream Node Scan Box */}
      <div className="grid min-w-0 gap-2.5 rounded-control border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Radar size={15} className="text-accent-ink" aria-hidden="true" />
              اسکن زندهٔ سرورهای بالادستی و تست اتصال
            </span>
            <p className="m-0 mt-0.5 text-[11.5px] text-muted">
              لوکیشن‌ها و وضعیت اتصال سرورها را از یک اشتراک فعال می‌خواند تا دقیق انتخاب کنید.
            </p>
          </div>
          <button
            type="button"
            className="secondary shrink-0 px-3 py-1.5 text-xs"
            disabled={scanning}
            onClick={() => void runScan(Boolean(scan?.has_sample))}
          >
            {scanning ? (
              <>
                <RefreshCw size={13} className="animate-spin" aria-hidden="true" />
                در حال اسکن و تست…
              </>
            ) : (
              <>
                <Activity size={13} aria-hidden="true" />
                {scan?.has_sample ? "اسکن مجدد" : "اسکن سرورها و تست وصل‌بودن"}
              </>
            )}
          </button>
        </div>

        {scanError && (
          <StatusBanner tone="error" className="text-xs">
            {scanError}
          </StatusBanner>
        )}

        {scan && !scan.has_sample && (
          <StatusBanner tone="warning" className="text-xs">
            {scan.message || "مشتری متصل به سرویس یافت نشد؛ می‌توانید کشورها را دستی انتخاب کنید."}
          </StatusBanner>
        )}

        {scan?.has_sample && preview && (
          <div className="grid gap-2.5 border-t border-border pt-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-tertiary px-2.5 py-1 font-medium text-foreground">
                کل سرورها: <strong className="tabular-nums">{digits(scan.total_nodes)}</strong>
              </span>
              {scan.health_checked && scan.healthy_nodes !== null && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 font-medium text-success">
                  وصل (TCP):{" "}
                  <strong className="tabular-nums">
                    {digits(scan.healthy_nodes)} از {digits(scan.total_nodes)}
                  </strong>
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 font-semibold text-accent-ink">
                <Eye size={13} aria-hidden="true" />
                تحویل به مشتری:{" "}
                <strong className="tabular-nums">{digits(preview.delivered.length)} سرور</strong>
              </span>
              {preview.failSafe && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-1 font-semibold text-warning">
                  <AlertTriangle size={13} aria-hidden="true" />
                  تضمین Fail-Safe فعال شد (هیچ نودی با فیلتر فعلی مطابقت نداشت)
                </span>
              )}
            </div>

            {preview.delivered.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-control border border-border bg-surface-tertiary p-2">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted">
                  <span>پیش‌نمایش لیست کانفیگ در اپلیکیشن مشتری (به ترتیب نمایش)</span>
                  <span className="tabular-nums">{digits(preview.delivered.length)} مورد</span>
                </div>
                <div className="grid gap-1">
                  {preview.delivered.slice(0, 14).map((node, idx) => (
                    <div
                      key={`${node.clean_remark}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded bg-surface px-2 py-1 text-[11.5px]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
                        <span className="shrink-0">{node.flag}</span>
                        <bdi dir="ltr" className="truncate font-mono text-[11px]">
                          {node.rendered_remark}
                        </bdi>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-surface-tertiary px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">
                          {node.protocol}
                        </span>
                        {node.healthy === true ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-success tabular-nums">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {node.latency_ms ? `${digits(node.latency_ms)}ms` : "وصل"}
                          </span>
                        ) : node.healthy === false ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-danger">
                            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                            قطع
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ))}
                  {preview.delivered.length > 14 && (
                    <span className="px-2 py-0.5 text-[11px] text-muted">
                      و {digits(preview.delivered.length - 14)} سرور دیگر…
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filter Controls (disabled visually when locked or off) */}
      <div
        className={`grid min-w-0 gap-3 transition-opacity ${
          lockedForUser
            ? "pointer-events-none opacity-60"
            : !value.enabled &&
                !value.guard_enabled &&
                !(value.remark_template ?? "").trim() &&
                Object.keys(value.country_names ?? {}).length === 0
              ? "opacity-80"
              : ""
        }`}
      >
        {/* Quick Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] font-medium text-muted">انتخاب سریع:</span>
          <button
            type="button"
            className="secondary px-2.5 py-1 text-[11.5px]"
            disabled={lockedForUser}
            onClick={() => applyPreset("de_it")}
          >
            🇩🇪 🇮🇹 فقط آلمان و ایتالیا (وصل‌ها)
          </button>
          <button
            type="button"
            className="secondary px-2.5 py-1 text-[11.5px]"
            disabled={lockedForUser}
            onClick={() => applyPreset("block_tr_us")}
          >
            مخفی‌سازی ترکیه و آمریکا
          </button>
          <button
            type="button"
            className="secondary px-2.5 py-1 text-[11.5px]"
            disabled={lockedForUser}
            onClick={() => applyPreset("reset")}
          >
            <RotateCcw size={12} aria-hidden="true" />
            بازنشانی
          </button>
        </div>

        {/* Mode selector */}
        <div className="grid grid-cols-1 gap-1.5 rounded-control border border-border bg-surface p-1 sm:grid-cols-3">
          {[
            { id: "all" as const, label: "همهٔ لوکیشن‌ها" },
            { id: "allow" as const, label: "فقط انتخاب‌شده‌ها" },
            { id: "block" as const, label: "مخفی‌سازی انتخاب‌شده‌ها" },
          ].map((opt) => {
            const active = value.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={lockedForUser}
                onClick={() =>
                  update({
                    enabled: opt.id !== "all" ? true : value.enabled,
                    mode: opt.id,
                  })
                }
                className={`rounded-[7px] px-2 py-1.5 text-center text-xs font-semibold transition-colors ${
                  active
                    ? "bg-accent text-white shadow-xs"
                    : "bg-transparent text-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Countries selection grid */}
        {value.mode !== "all" && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {value.mode === "allow"
                  ? "کشورهایی که به مشتری نمایش داده شوند:"
                  : "کشورهایی که از ساب مشتری حذف شوند:"}
              </span>
              <span className="text-[11px] text-muted tabular-nums">
                {digits(value.countries.length)} کشور انتخاب‌شده
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
              {visibleCountries.map((country) => {
                const selected = value.countries.includes(country.code);
                const stats = scannedByCode.get(country.code);
                return (
                  <button
                    key={country.code}
                    type="button"
                    disabled={lockedForUser}
                    onClick={() => toggleCountry(country.code)}
                    className={`flex min-w-0 items-center justify-between gap-1.5 rounded-control border px-2.5 py-2 text-right text-xs transition-colors ${
                      selected
                        ? value.mode === "block"
                          ? "border-danger bg-danger-soft font-semibold text-danger"
                          : "border-accent bg-accent-soft font-semibold text-accent-ink"
                        : "border-border bg-surface text-foreground hover:border-border-strong"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <span className="shrink-0 text-sm">{country.flag}</span>
                      <span className="truncate">{country.name_fa}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {stats && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                            scan?.health_checked && stats.healthy === 0
                              ? "bg-danger-soft text-danger"
                              : "bg-surface-tertiary text-muted"
                          }`}
                        >
                          {scan?.health_checked
                            ? `${digits(stats.healthy)}/${digits(stats.total)}`
                            : digits(stats.total)}
                        </span>
                      )}
                      {selected && <Check size={13} aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {catalog.length > visibleCountries.length || showAllCountries ? (
              <button
                type="button"
                className="justify-self-start bg-transparent p-0 text-xs font-medium text-accent-ink hover:underline"
                onClick={() => setShowAllCountries((v) => !v)}
              >
                {showAllCountries ? "نمایش کشورهای پرتکرار" : "مشاهدهٔ همهٔ کشورها…"}
              </button>
            ) : null}

            {/* Priority ordering strip for allow mode */}
            {value.mode === "allow" && orderedSelectedCountries.length >= 2 && (
              <div className="rounded-control border border-border bg-surface p-2.5">
                <span className="mb-1.5 block text-[11.5px] font-semibold text-foreground">
                  اولویت نمایش در بالای لیست V2Ray مشتری (از اول به آخر):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {orderedSelectedCountries.map((code, idx) => {
                    const item = catalogByCode.get(code);
                    return (
                      <div
                        key={code}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-tertiary px-2 py-1 text-xs"
                      >
                        <span className="font-bold text-accent-ink tabular-nums">
                          {digits(idx + 1)}.
                        </span>
                        <span>{item?.flag || "🌐"}</span>
                        <span className="font-medium text-foreground">
                          {item?.name_fa || code}
                        </span>
                        <button
                          type="button"
                          className="min-h-7 rounded p-1 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30"
                          disabled={idx === 0 || lockedForUser}
                          onClick={() => moveCountryOrder(code, -1)}
                          aria-label={`افزایش اولویت ${item?.name_fa || code}`}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="min-h-7 rounded p-1 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30"
                          disabled={idx === orderedSelectedCountries.length - 1 || lockedForUser}
                          onClick={() => moveCountryOrder(code, 1)}
                          aria-label={`کاهش اولویت ${item?.name_fa || code}`}
                        >
                          <ArrowDown size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Only Healthy toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-control border border-border bg-surface p-3">
          <div className="min-w-0 flex-1">
            <strong className="block text-xs font-semibold text-foreground">
              حذف خودکار سرورهای آفلاین / داون (تست اتصال TCP هر ۵ دقیقه)
            </strong>
            <p className="m-0 mt-0.5 text-[11.5px] leading-5 text-muted">
              سرورهایی که پورت آن‌ها خاموش یا تایم‌اوت باشد خودکار از لینک مشتری حذف می‌شوند. برای
              محدودیت‌های اینترنت ایران، انتخاب دستی لوکیشن‌های پایدار (مثل آلمان و ایتالیا) بهترین
              نتیجه را دارد.
            </p>
          </div>
          <ToggleSwitch
            checked={value.only_healthy}
            onChange={(checked) =>
              update({
                only_healthy: checked,
                enabled: checked ? true : value.enabled,
              })
            }
            disabled={lockedForUser}
            label="حذف خودکار سرورهای قطع"
          />
        </div>

        {/* Custom Config Naming Studio (always usable even without country filtering) */}
        <div className="grid min-w-0 gap-2.5 rounded-control border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <strong className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Tag size={14} className="text-accent-ink" aria-hidden="true" />
                الگوی نام‌گذاری اختصاصی کانفیگ‌ها در V2Ray
              </strong>
              <p className="m-0 mt-0.5 text-[11.5px] leading-5 text-muted">
                نام هر سرور در اپلیکیشن مشتری را دلخواه تعریف کنید (مثلاً{" "}
                <bdi dir="ltr" className="font-mono text-foreground">
                  DE-Vpn-{brandLabel.trim() || "Bestvip"}1
                </bdi>
                ). حتی بدون فیلتر کشورها هم اعمال می‌شود.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted">الگوهای آماده:</span>
            {NAMING_PRESETS.map((preset) => {
              const active = (value.remark_template ?? "") === preset.template;
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={lockedForUser}
                  onClick={() => update({ remark_template: preset.template })}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-accent bg-accent-soft text-accent-ink"
                      : "border-border bg-surface-tertiary text-muted hover:text-foreground"
                  }`}
                >
                  <bdi dir="ltr">{preset.label}</bdi>
                </button>
              );
            })}
          </div>

          <Field
            label="الگوی سراسری نام کانفیگ (خالی = نام اصلی تمیزشده)"
            hint="متغیرهای زیر را با یک کلیک اضافه کنید:"
          >
            <input
              dir="ltr"
              maxLength={80}
              disabled={lockedForUser}
              value={value.remark_template ?? ""}
              onChange={(e) => update({ remark_template: e.target.value })}
              placeholder="{code}-Vpn-{brand}{num}"
              className="font-mono text-xs"
            />
          </Field>

          <div className="flex flex-wrap gap-1.5">
            {NAMING_TOKENS.map((item) => (
              <button
                key={item.token}
                type="button"
                disabled={lockedForUser}
                onClick={() =>
                  update({
                    remark_template: `${value.remark_template ?? ""}${item.token}`.slice(0, 80),
                  })
                }
                className="rounded border border-border bg-surface-tertiary px-2 py-0.5 text-[11px] text-foreground hover:border-accent"
              >
                <bdi dir="ltr" className="font-mono font-semibold text-accent-ink">
                  {item.token}
                </bdi>{" "}
                <span className="text-muted">{item.label}</span>
              </button>
            ))}
          </div>

          <div className="rounded-control border border-border bg-surface-tertiary px-3 py-2">
            <span className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted">
              <Sparkles size={12} className="text-accent-ink" aria-hidden="true" />
              پیش‌نمایش زندهٔ نام کانفیگ‌ها در اپلیکیشن مشتری:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {sampleNamingPreviews.map((sample, idx) => (
                <span
                  key={`${sample}-${idx}`}
                  dir="ltr"
                  className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] font-medium text-foreground"
                >
                  {sample}
                </span>
              ))}
            </div>
          </div>

          {/* Per-country custom names collapsible */}
          <div className="rounded-control border border-border bg-surface-tertiary/60">
            <button
              type="button"
              aria-expanded={showPerCountryNames}
              className="flex w-full items-center justify-between gap-2 bg-transparent px-3 py-2 text-xs font-semibold text-foreground"
              onClick={() => setShowPerCountryNames((v) => !v)}
            >
              <span>
                نام‌گذاری اختصاصی برای هر کشور جداگانه{" "}
                {Object.keys(value.country_names ?? {}).length > 0 && (
                  <span className="text-accent-ink tabular-nums">
                    ({digits(Object.keys(value.country_names ?? {}).length)} کشور تنظیم‌شده)
                  </span>
                )}
              </span>
              {showPerCountryNames ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showPerCountryNames && (
              <div className="grid gap-2 border-t border-border p-2.5 sm:grid-cols-2">
                {visibleCountries.slice(0, 12).map((country) => (
                  <label
                    key={country.code}
                    className="grid gap-1 text-[11.5px] font-medium text-foreground"
                  >
                    <span className="flex items-center justify-between">
                      <span>
                        {country.flag} {country.name_fa}
                      </span>
                      <span className="font-mono text-[10.5px] text-muted">{country.code}</span>
                    </span>
                    <input
                      dir="ltr"
                      maxLength={64}
                      disabled={lockedForUser}
                      value={(value.country_names ?? {})[country.code] ?? ""}
                      onChange={(e) => updateCountryName(country.code, e.target.value)}
                      placeholder={`${country.code}-Vpn-${brandLabel.trim() || "Bestvip"}{num}`}
                      className="font-mono text-xs"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Subscription Device (Happ HWID) & IP Lock Guard */}
        <div className="grid min-w-0 gap-2.5 rounded-control border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <strong className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Lock size={14} className="text-accent-ink" aria-hidden="true" />
                پیش‌فرض پیشنهادی قفل دستگاه و IP (قابل تنظیم مستقل برای هر مشتری)
              </strong>
              <p className="m-0 mt-0.5 text-[11.5px] leading-5 text-muted">
                محدودیت IP، قفل Happ HWID و قطع خودکار در تخلف را می‌توانید به‌صورت جداگانه هنگام ساخت اشتراک
                یا داخل مدیریت سرویس هر مشتری تنظیم کنید؛ مقادیر زیر فقط پیش‌فرض مشتریانی است که تنظیم اختصاصی
                ندارند.
              </p>
            </div>
            <ToggleSwitch
              checked={Boolean(value.guard_enabled)}
              onChange={(checked) => update({ guard_enabled: checked })}
              disabled={lockedForUser}
              label="فعال‌سازی قفل دستگاه و IP"
            />
          </div>

          {value.guard_enabled && (
            <div className="grid gap-3 border-t border-border pt-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <ToggleSwitch
                  checked={value.guard_hwid_enabled !== false}
                  onChange={(checked) => update({ guard_hwid_enabled: checked })}
                  disabled={lockedForUser}
                  label="قفل سخت‌افزاری HWID (اپلیکیشن Happ)"
                  description="ارسال هدر رسمی اجبار HWID + ثبت مدل گوشی"
                />

                <ToggleSwitch
                  checked={value.happ_hide_settings !== false}
                  onChange={(checked) => update({ happ_hide_settings: checked })}
                  disabled={lockedForUser}
                  label="قفل مخفی‌سازی و کپی در Happ"
                  description="ارسال hide-settings: 1 برای جلوگیری از Share کانفیگ"
                />

                <ToggleSwitch
                  checked={value.guard_ip_lock_enabled !== false}
                  onChange={(checked) => update({ guard_ip_lock_enabled: checked })}
                  disabled={lockedForUser}
                  label="ثبت و قفل IP (v2rayNG / V2Box / بقیه)"
                  description="ثبت IP مشتری در اولین دریافت و مسدودی IP غیرمجاز"
                />

                <ToggleSwitch
                  checked={Boolean(value.guard_auto_suspend_on_violation)}
                  onChange={(checked) => update({ guard_auto_suspend_on_violation: checked })}
                  disabled={lockedForUser}
                  label="قطع کامل ساب هنگام ورود IP غیرمجاز"
                  description="کل اشتراک قفل می‌شود تا شما از پنل آزادش کنید"
                />

                <ToggleSwitch
                  checked={Boolean(value.guard_happ_only)}
                  onChange={(checked) => update({ guard_happ_only: checked })}
                  disabled={lockedForUser}
                  label="الزام فقط Happ"
                  description="رد کلاینت‌های بدون HWID"
                />
              </div>

              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                <Field label="سقف پیش‌فرض دستگاه / IP مجاز">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    disabled={lockedForUser}
                    value={maxDevicesDraft}
                    onChange={(e) => {
                      const clean = normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 2);
                      setMaxDevicesDraft(clean);
                      if (clean) {
                        const n = Math.max(1, Math.min(20, Number(clean)));
                        update({ guard_default_max_devices: n });
                      }
                    }}
                    onBlur={() => {
                      const n = Math.max(1, Math.min(20, Number(maxDevicesDraft) || 1));
                      setMaxDevicesDraft(String(n));
                      update({ guard_default_max_devices: n });
                    }}
                  />
                </Field>
                <Field group label="دقت تطابق IP (برای V2Ray/V2Box)">
                  <div className="grid grid-cols-2 gap-1 rounded-control border border-border bg-surface-tertiary p-1">
                    {[
                      { id: "exact" as const, label: "IP دقیق" },
                      { id: "subnet24" as const, label: "رنج /24" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={(value.guard_ip_match_mode ?? "exact") === opt.id}
                        disabled={lockedForUser}
                        onClick={() => update({ guard_ip_match_mode: opt.id })}
                        className={`min-h-9 rounded px-2 py-1 text-[11px] font-semibold ${
                          (value.guard_ip_match_mode ?? "exact") === opt.id
                            ? "bg-accent text-white"
                            : "bg-transparent text-muted"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>

              <Field
                label="پیام اطلاع‌رسانی بالای صفحهٔ اپ Happ (اختیاری)"
                hint="تا ۱۸۰ نویسه — به‌صورت خودکار در بالای صفحهٔ Happ نمایش داده می‌شود."
              >
                <input
                  maxLength={180}
                  disabled={lockedForUser}
                  value={value.happ_announce ?? ""}
                  onChange={(e) => update({ happ_announce: e.target.value })}
                  placeholder="مثلاً پشتیبانی ۲۴ ساعته در تلگرام @my_support"
                />
              </Field>
            </div>
          )}
        </div>

        {/* Advanced Collapsible (Protocols, Max Nodes, Keywords) */}
        <div className="rounded-control border border-border bg-surface">
          <button
            type="button"
            aria-expanded={showAdvanced}
            className="flex w-full items-center justify-between gap-2 bg-transparent px-3 py-2.5 text-xs font-semibold text-foreground"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal size={14} className="text-muted" aria-hidden="true" />
              تنظیمات پیشرفته (پروتکل‌ها، سقف تعداد سرور و کلمات کلیدی)
            </span>
            {showAdvanced ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {showAdvanced && (
            <div className="grid gap-3 border-t border-border p-3">
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  محدودکردن پروتکل‌ها (خالی = همهٔ پروتکل‌ها)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {protocols.map((proto) => {
                    const active = value.protocols.includes(proto);
                    const count = scannedProtoCounts.get(proto);
                    return (
                      <button
                        key={proto}
                        type="button"
                        disabled={lockedForUser}
                        onClick={() => toggleProtocol(proto)}
                        className={`rounded-full border px-2.5 py-1 font-mono text-[11.5px] font-medium transition-colors ${
                          active
                            ? "border-accent bg-accent-soft text-accent-ink"
                            : "border-border bg-surface-tertiary text-muted hover:text-foreground"
                        }`}
                      >
                        {PROTOCOL_LABELS[proto] || proto.toUpperCase()}
                        {count !== undefined ? ` (${digits(count)})` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-3">
                <Field label="حداکثر تعداد سرور (۰ = نامحدود)">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    disabled={lockedForUser}
                    value={maxNodesDraft}
                    onChange={(e) => {
                      const clean = normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 2);
                      setMaxNodesDraft(clean);
                      if (clean !== "") {
                        const n = Math.max(0, Math.min(50, Number(clean)));
                        update({ max_nodes: n, enabled: n > 0 ? true : value.enabled });
                      }
                    }}
                    onBlur={() => {
                      const n = Math.max(0, Math.min(50, Number(maxNodesDraft) || 0));
                      setMaxNodesDraft(String(n));
                      update({ max_nodes: n, enabled: n > 0 ? true : value.enabled });
                    }}
                  />
                </Field>
                <Field label="فقط شامل کلمات (با ویرگول)">
                  <input
                    disabled={lockedForUser}
                    value={includeText}
                    placeholder="مثلاً VIP, Reality"
                    onChange={(e) => {
                      setIncludeText(e.target.value);
                      const list = parseKeywordsInput(e.target.value);
                      update({
                        include_keywords: list,
                        enabled: list.length > 0 ? true : value.enabled,
                      });
                    }}
                  />
                </Field>
                <Field label="حذف سرورهای دارای کلمات (با ویرگول)">
                  <input
                    disabled={lockedForUser}
                    value={excludeText}
                    placeholder="مثلاً Test, Relay"
                    onChange={(e) => {
                      setExcludeText(e.target.value);
                      const list = parseKeywordsInput(e.target.value);
                      update({
                        exclude_keywords: list,
                        enabled: list.length > 0 ? true : value.enabled,
                      });
                    }}
                  />
                </Field>
              </div>
            </div>
          )}
        </div>

        {/* Operator-friendly / CDN Subscription Domain (MCI, Irancell, Rightel without VPN) */}
        <div className="grid min-w-0 gap-2.5 rounded-control border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <strong className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Globe2 size={14} className="text-accent-ink" aria-hidden="true" />
                دامنهٔ اختصاصی سابسکریپشن (بدون نیاز به فیلترشکن روی همراه اول و همهٔ اپراتورها)
              </strong>
              <p className="m-0 mt-0.5 text-[11.5px] leading-5 text-muted">
                اگر روی همراه اول یا برخی اپراتورها آپدیت ساب نیاز به VPN دارد، آدرس یک دامنهٔ تمیز
                کلودفلر یا Cloudflare Worker (مثلاً{" "}
                <bdi dir="ltr" className="font-mono text-foreground">
                  https://sub.yourdomain.com
                </bdi>
                ) را اینجا وارد کنید تا تمام لینک‌های{" "}
                <bdi dir="ltr" className="font-mono text-foreground">
                  /sub/...
                </bdi>{" "}
                روی همهٔ اپراتورها مستقیم و بدون فیلتر باز شوند.
              </p>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-1 items-start gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Field
              label="آدرس پایهٔ HTTPS سابسکریپشن (اختیاری)"
              hint="خالی بگذارید تا از دامنهٔ پیش‌فرض پنل استفاده شود. فقط آدرس معتبر با https://"
            >
              <input
                type="url"
                dir="ltr"
                disabled={lockedForUser}
                value={value.public_sub_base_url ?? ""}
                placeholder="https://sub.yourdomain.com"
                onChange={(e) => update({ public_sub_base_url: e.target.value.trim() })}
              />
            </Field>
            <div className="flex items-end sm:pt-6">
              <button
                type="button"
                className="secondary min-h-9 w-full text-xs sm:w-auto"
                onClick={copyWorkerScript}
              >
                {workerCopied ? (
                  <>
                    <Check size={13} aria-hidden="true" />
                    کد Worker کپی شد
                  </>
                ) : (
                  <>
                    <Copy size={13} aria-hidden="true" />
                    کپی کد آماده Cloudflare Worker
                  </>
                )}
              </button>
            </div>
          </div>

          {(value.public_sub_base_url || "").trim() ? (
            <div className="rounded-control border border-border bg-surface-tertiary/70 px-2.5 py-2 text-[11px] text-muted">
              پیش‌نمایش لینک تحویلی به مشتری:{" "}
              <bdi dir="ltr" className="font-mono font-semibold text-foreground break-all">
                {(value.public_sub_base_url || "").trim().replace(/\/+$/, "")}/sub/SAMPLE_TOKEN
              </bdi>
            </div>
          ) : null}

          <details className="rounded-control border border-border bg-surface-tertiary/55 px-2.5 py-2 text-[11px] leading-5 text-muted">
            <summary className="cursor-pointer font-semibold text-foreground">
              راهنمای ۲ دقیقه‌ای راه‌اندازی روی کلودفلر (رایگان و قابل استفاده روی همراه اول، ایرانسل و رایتل)
            </summary>
            <ol className="m-0 mt-1.5 grid gap-1 pr-4">
              <li>
                در پنل Cloudflare وارد بخش <strong>Workers &amp; Pages</strong> شوید و یک Worker جدید بسازید.
              </li>
              <li>
                دکمهٔ «کپی کد آماده Cloudflare Worker» بالا را بزنید، داخل Worker پیست و Deploy کنید و یک Custom Domain (مثل <bdi dir="ltr" className="font-mono">sub.yourdomain.com</bdi>) به آن وصل کنید.
              </li>
              <li>
                آدرس HTTPS نهایی را در کادر بالا ذخیره کنید؛ برای ثبت دقیق IP واقعی مشتریان در محافظت ضد اشتراک‌گذاری، در فایل <bdi dir="ltr" className="font-mono">.env</bdi> سرور <bdi dir="ltr" className="font-mono">NEXORA_TRUST_CF_HEADER=1</bdi> بگذارید.
              </li>
            </ol>
          </details>
        </div>

        <div className="flex items-start gap-2 rounded-control border border-emerald-500/20 bg-success-soft/60 px-3 py-2 text-[11.5px] leading-5 text-foreground">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
          <span>
            <strong>تضمین ضدخطا (Fail-Safe):</strong> اگر به هر دلیل هیچ سروری با فیلتر شما همخوانی
            نداشته باشد، تمام سرورهای بالادستی به‌صورت خودکار تحویل داده می‌شوند تا اشتراک مشتری هرگز
            خالی نماند.
          </span>
        </div>
      </div>
    </div>
  );
}
