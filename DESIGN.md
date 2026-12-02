---
name: Nexora Operations Console
description: Lavender & Amethyst Persian RTL multi-tenant operations console (Dribbble 26150398 inspired light default) paired with an Obsidian & Cobalt dark mode toggle and Motion-powered telemetry.
colors:
  lavender-ground: "#f4f3fa"
  shell-white: "#ffffff"
  surface-white: "#ffffff"
  lavender-tint: "#f7f5fc"
  lavender-well: "#faf9fe"
  ink-charcoal: "#1f1c2e"
  ink-muted: "#645e78"
  amethyst-primary: "#655fa6"
  amethyst-hover: "#544e92"
  amethyst-ink: "#524a94"
  on-amethyst: "#ffffff"
  plum-secondary: "#9a5d7a"
  emerald-signal: "#166e4e"
  amber-pending: "#8c5308"
  crimson-alert: "#a23244"
  obsidian-ground: "#080b12"
  obsidian-shell: "#0c111c"
  obsidian-surface: "#111827"
  cobalt-dark-primary: "#2563eb"
  cobalt-dark-ink: "#60a5fa"
  teal-dark-secondary: "#2dd4bf"
typography:
  display:
    fontFamily: "IRANSansX, Vazirmatn, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0em"
  headline:
    fontFamily: "IRANSansX, Vazirmatn, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0em"
  title:
    fontFamily: "IRANSansX, Vazirmatn, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0em"
  body:
    fontFamily: "IRANSansX, Vazirmatn, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "IRANSansX, Vazirmatn, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  control: "10px"
  panel: "14px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.amethyst-primary}"
    textColor: "{colors.on-amethyst}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.amethyst-hover}"
    textColor: "{colors.on-amethyst}"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
    height: "44px"
  card-panel:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.panel}"
    padding: "20px"
  card-unavailable:
    backgroundColor: "{colors.lavender-well}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.panel}"
    padding: "20px"
  input-field:
    backgroundColor: "{colors.lavender-well}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
    height: "44px"
  badge-status:
    backgroundColor: "{colors.lavender-tint}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
---

# Design System: Nexora Operations Console

## Overview

**Creative North Star: "The Amethyst Telemetry Workspace"**

Nexora defaults to a quiet lavender-mist SaaS console inspired by modern financial workspaces (`Dribbble 26150398`), pairing elevated pure white cards with amethyst purple (`#655fa6`) controls, muted plum secondary telemetry (`#9a5d7a`), and deep plum-charcoal typography (`#1f1c2e`). Operators who prefer low-glare shifts can switch cleanly into the synchronized Obsidian & Cobalt dark theme (`data-theme="dark"`) from both the login screen and the sticky top bar.

Rather than flattening real records and unimplemented capabilities into uniform placeholders, Nexora highlights verified local operational telemetry with Motion-driven counters (`NumberTicker`), dual-mode line/bar analytics (`AnimatedTabs`), sliding navigation pills, and a live readiness pulse while separating unimplemented Connectix, wallet, subscription, and Telegram capabilities into recessed dashed containers.

**Key Characteristics:**
- Light-first lavender ground (`#f4f3fa`) and crisp white surfaces paired with an accessible Obsidian & Cobalt dark switch (`data-theme="dark"`)
- Real Motion (`domMax`) interactions across sidebar indicator glide, `NumberTicker` KPI counts, `AnimatedTabs` (`layoutId`), buttons, dropdowns, charts, and native top-layer `<dialog>` portals
- Honest architectural distinction between live PostgreSQL tenant state and gated Connectix dependencies
- Bilingual resilience: Persian RTL flow anchored by locally hosted `Vazirmatn` alongside `<bdi>`-isolated LTR credentials, dates, and changed fields
- Full `prefers-reduced-motion` bypass, minimum `44px` controls, and verified responsiveness from `360px` to `1440px`

## Colors

Light lavender neutrality anchors long scannable tables and charts cleanly, keeping vivid amethyst strictly for active navigation, primary CTAs, focus indicators, and key customer trend lines.

### Primary
- **Amethyst Primary** (`amethyst-primary`): Reserved for primary actions, live active-ratio bars, line/stacked chart series, focus indicators, and primary CTAs (`#655fa6` in light theme; `#2563eb` Cobalt in dark theme).
- **Amethyst Hover** (`amethyst-hover`): Pointer hover state on primary controls (`#544e92`).
- **Amethyst Ink** (`amethyst-ink`): Accessible purple text ink (`#524a94` on white/lavender, shifting to `#60a5fa` on dark obsidian).

### Secondary
- **Plum Secondary** (`plum-secondary`): Dedicated secondary series color (`#9a5d7a`) for admin reseller trend lines and stacked bar shares (`#2dd4bf` teal in dark mode).

### Neutral
- **Lavender Ground** (`lavender-ground`): Root viewport canvas (`#f4f3fa`) framing white shell/card layers (`#080b12` in dark mode).
- **Shell White** (`shell-white`) & **Surface White** (`surface-white`): Persistent sidebar rail, sticky header, cards, and data tables (`#0c111c` / `#111827` in dark mode).
- **Lavender Tint** (`lavender-tint`) & **Lavender Well** (`lavender-well`): Subtle hover washes, active control tracks, input wells, and gated dashed containers.
- **Ink Charcoal** (`ink-charcoal`) & **Ink Muted** (`ink-muted`): High-contrast body ink and slate-plum secondary metadata.

### Semantic & Gated States
- **Emerald Signal** (`emerald-signal`): Active badges, live PostgreSQL readiness (`دریافت شد` + `StatusPulse`), and creation events.
- **Amber Pending** (`amber-pending`): Pending upstream Connectix integration (`در انتظار مستندات`), suspended accounts, and credential resets.
- **Crimson Alert** (`crimson-alert`): Archived records, alert banners (`role="alert"`), and archive confirmations.

### Named Rules
**The Honest Gating Rule.** Never render an unimplemented Connectix, wallet, subscription, or Telegram metric with primary solid fills, animated gauges, or invented zeroes; place unavailable capabilities inside dashed recessed wells (`card-unavailable`) or muted `ناموجود` rows.
**The Dual-Theme Contrast Parity Rule.** All CSS variables in `:root` (Lavender/Amethyst light) and `:root[data-theme="dark"]` (Obsidian/Cobalt dark) share identical token names and preserve `>=4.5:1` body contrast across themes.

## Typography

**Display Font:** IRANSansX, Vazirmatn, sans-serif (bundled OFL variable `Vazirmatn` WOFF2 locally self-hosted with `font-display: swap`)
**Body Font:** IRANSansX, Vazirmatn, sans-serif
**Label/Mono Font:** Inherited UI family paired with `tabular-nums` and `<bdi>` / `dir="ltr"` isolation

**Character:** Compact Persian geometric sans engineered for readable RTL labels alongside aligned LTR numerical telemetry without external font network requests.

### Hierarchy
- **Display** (`700`, `1.875rem` / `30px` on desktop KPI figures, `1.2` line height): Animated `NumberTicker` counts inside metric cards.
- **Headline** (`700`, `1.625rem` / `26px`, `1.3` line height): Screen titles (`نمای کلی`, `نمایندگان`, `مشتریان`, `رویدادهای سامانه`) and split-viewport login heading (`28px`).
- **Title** (`600`, `1rem` / `16px`, `1.4` line height): Section headings (`روند ثبت روزانه`, `وضعیت سرویس‌ها`, `آخرین نمایندگان`), dialogs, and buttons.
- **Body** (`400`, `0.875rem` / `14px`, `1.7` line height): Descriptions, table cells, audit entries, and `16px` mobile inputs.
- **Label** (`500`, `0.75rem` / `12px`, `1.4` line height): Captions, status pills, tab buttons, and axis ticks.

### Named Rules
**The RTL Bidirectional Boundary Rule.** Isolate Latin identifiers, changed field names, phone/email contacts, and password reveal wrappers inside `<bdi>` or `dir="ltr"` boundaries so RTL mirroring never misaligns credentials.
**The Tabular Numerals Rule.** Apply `font-variant-numeric: tabular-nums` across animated KPI tickers, dates, quotas, and pagination counts.

## Layout

Desktop layouts (`>=1024px`) place a collapsible sticky RTL rail (`240px` <-> `80px`) alongside a fluid `1500px`-capped workspace under a `64px` sticky topbar containing workspace breadcrumb, theme switcher, user chip, and logout.

- **Overview Grid:** Header stacks at `<640px`, KPIs grid 2 columns (`<1200px`) -> 4 columns (`>=1200px`). Analytics and service readiness share a unified `minmax(0,1fr)_minmax(330px,0.48fr)` grid from `1200px+` so `1280px` and `1440px` maintain aligned panel edges and single-line pipeline badges.
- **Records Toolbar & Responsive Rows:** Quick status `AnimatedTabs` strip sits cleanly above the search/filter bar (`>=120px` equal two-column select widths at `360px`); tables stack cleanly into labeled vertical cards below `768px`.

## Elevation & Depth

Light mode (`:root`) adds whisper-soft lavender atmospheric elevation (`--shadow-card`) on top of `1px` crisp borders so white panels float cleanly over `#f4f3fa`; dark mode (`data-theme="dark"`) removes card shadows in favor of flat tonal stepping (`--shadow-card: none`). Floating dialogs, tooltips, and listboxes always use `--shadow-overlay`.

### Shadow Vocabulary
- **Atmospheric Card Lift** (`box-shadow: 0 1px 2px rgba(31, 28, 46, 0.04), 0 10px 26px -18px rgba(101, 95, 166, 0.22)`): Subtle light-theme panel lift; `none` in dark mode.
- **Overlay Elevation** (`box-shadow: 0 22px 48px -12px rgba(31, 28, 46, 0.18)` light; `0 22px 54px -14px rgba(0, 0, 0, 0.72)` dark): Portaled `<dialog>`, chart tooltips, and custom listbox popups.

### Named Rules
**The Shared-Layout Motion Rule.** Active navigation links and tab strips glide smoothly via Motion `layoutId` spring transitions (`domMax`) and reduce cleanly to `0ms` / `transform: none` when `prefers-reduced-motion: reduce` is active.

## Shapes

Panels use `14px` rounding (`--radius-panel`), interactive controls and inner surface rows use `10px` (`--radius-control`), nested tab pills use `8px`, and status pills use `6px` (`rounded-md`) or full-pill (`9999px`) gauges. Dashed `1px` borders distinguish unavailable modules across all viewports.

## Components

### Buttons
- **Shape:** `10px` (`--radius-control`), `44px` minimum height (`min-h-11`), wrapped in `MotionButton` (`whileHover={{ y: -1 }}`, `whileTap={{ scale: 0.985 }}`, bypassed under reduced motion).
- **Primary / Secondary / Danger / Text:** Amethyst `#655fa6` primary CTA (`hover: #544e92`), hairline-bordered white secondary buttons, rose danger actions, and subtle amethyst text links.

### Chips & Tabs
- **AnimatedTabs:** Shared-layout tab switcher (`role="tablist"` / `role="tab"`, ArrowLeft/ArrowRight RTL keyboard support) powering chart view mode (`روند خطی` | `ستونی روزانه`) and quick record status filtering (`همه`, `فعال`, `تعلیق‌شده`, `غیرفعال` / `بایگانی‌شده`).
- **Badges:** Semantic pills + animated `StatusPulse` dot beside live local telemetry.

### Cards / Containers & Charts
- **StatCard + NumberTicker:** Animated numerical count-up (`0.42s`) with active-ratio gauge bar (`active / total`), hover lift (`y: -3`, `scale: 1.012`), and recessed dashed styling on unavailable tiles.
- **Dual-Mode GrowthChart:** Crossfades cleanly via `AnimatePresence` between SVG area/line curves (`640x200`) and stacked two-tone vertical columns (`barCeiling` capped at `100%`), sharing an accessible `44px`-tall range slider and toggleable daily data table.

### Inputs, Navigation & Service Pipeline
- **Inputs & Custom Combobox:** Recessed `#faf9fe` inputs (`16px` mobile font), `<dir="ltr">` password toggle wrapper, keyboard `AnimatedSelect`, and connected 4-station **Service Readiness Pipeline** (`اطلاعات محلی`, `اتصال Connectix`, `ربات تلگرام`, `همگام‌سازی VPN`) with local isolation readout.

## Do's and Don'ts

### Do:
- **Do** keep `NumberTicker` and chart curves strictly tied to live PostgreSQL responses and bypass animations immediately under `prefers-reduced-motion`.
- **Do** preserve both the light Lavender/Amethyst default (`Dribbble 26150398`) and the Obsidian/Cobalt `data-theme="dark"` theme tokens in lockstep.
- **Do** maintain `120px+` combobox widths and `44px` touch height (`input[type="range"]` and buttons) down to `360px` mobile viewports.

### Don't:
- **Don't** wrap an initially animated `<m.polyline>` inside `<AnimatePresence initial={false}>` or its entrance draw stroke will be suppressed on initial mount.
- **Don't** compute stacked bar heights against a single-series ceiling (`max(customers, resellers)`), which causes combined bars to overflow their container.
- **Don't** invent placeholder balances, green Connectix lights, one-sided decorative bars, or eyebrow kickers above headings.
