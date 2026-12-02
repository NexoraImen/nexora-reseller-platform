# Nexora Operations Console Design System (Dual-Theme Lavender Light + Obsidian Dark — 2026-11-25)

Status: **Active dual-theme design contract** — per the owner's 2026-11-25 choices, the primary default theme implements the refined **Lavender & Amethyst SaaS workspace (`Dribbble 26150398`)** paired with an interactive **Obsidian & Cobalt (`data-theme="dark"`)** switch, Motion `domMax` shared-layout active navigation/tab pills (`AnimatedTabs`), `NumberTicker` KPI animations, and `MotionButton` / `StatusPulse` primitives in [`DESIGN.md`](../DESIGN.md) and [`.impeccable/design.json`](../.impeccable/design.json).

The earlier 2026-11-19 single-theme Finance Dashboard specification below is retained for historical context alongside the current canonical tokens in [`DESIGN.md`](../DESIGN.md).

---

# Historical: Nexora light dashboard design system

Status: implemented local-dashboard contract, verified through three rendered refinement rounds on 2026-11-19. The owner's Part 2.3 and autonomous redesign brief supersede the older dark candidate. No theme switch or unrelated UI kit is introduced.

This document records the shared dashboard contract. `DESIGN_IMPLEMENTATION.md` maps it to the actual source and `REDESIGN_AUDIT.md` records visual findings and evidence. Unavailable finance/provider modules remain outside the implemented functionality; a documented convention is not evidence that every future module exists.

## Direction

Reference: Ghulam / Upnow Studio, [Finance Dashboard design](https://dribbble.com/shots/26150398-Finance-Dashboard-design). Use a light finance workspace, quiet neutral page, white panels, controlled lavender/purple, balanced data density and clear tables. Preserve Nexora's name, shield identity, Persian terminology and RTL behavior. Do not copy proprietary reference assets.

The public reference page supplied its palette; the current interactive browser reached a human-verification challenge. No challenge was solved. Exact pixel fidelity to an inaccessible reference image is not claimed.

## Foundations

- Reference palette: `#DFDBE5`, `#CAB6C2`, `#B1B3C9`, `#B1676A`, `#A3768B`, `#655FA6`, `#505153`.
- Page: lavender neutral `#F5F3F7`; white panel; secondary surface `#F7F5F9`; primary ink `#343238`; secondary ink `#6A6672`.
- Primary action/selected navigation: `#655FA6`; hover: `#554F91`; restrained lavender wash `#EFEDF8`.
- Success: green `#226B50` on `#E8F5EF`; warning: amber `#855507` on `#FFF3D9`; error/destructive: `#943E45` on `#F9E9EA`. Reference rose/plum are category decoration, not small semantic text.
- All colors, fonts, spacing and elevation are shared CSS tokens. No per-page palette.
- Spacing: 4, 8, 12, 16, 20, 24, 32px. Main gutters 32px at 1024px and above, 16px below 1024px; vertical page padding 24px. Panel padding 24px, reduced to 20px below 640px.
- Panel radius 12px; controls 8px; status badges 6px. Quiet border, one restrained panel shadow; no gradients/glow.
- Outline Lucide icons at 16/18/20px. Icons adjacent to labels are decorative and hidden from assistive technology.

## Typography

`IRANSansX, Vazirmatn, sans-serif`. IRANSansX remains a locally installed optional font; no proprietary file is copied. The open-source Vazirmatn variable WOFF2 and OFL license are bundled in `frontend/public/fonts/vazirmatn/`, loaded from the same origin with `font-display: swap` and preloaded by `frontend/index.html`. Dashboard body 14px/1.8, field text 14px (16px phone, including the chart-period select), labels 12–13px, card values 30px, chart summary 28px, overview heading 26px and chart/record section headings 16px. Unavailable values use 20px, reduced to 18px on phones. Use weights 400/500/600/700, Persian numbers and `font-variant-numeric: tabular-nums`.

## Components and states

- **Card:** one containment layer, titled semantic section, optional contextual action. No nested decorative panels.
- **StatCard:** label, factual figure or explicit unavailable text, concise scope note. No invented percentages or trend arrows.
- **Chart:** actual local registration counts only; zero baseline; date range 7/30/90 days; oldest to newest on the x-axis even inside RTL; customer and reseller series differ by dash pattern and labels. Pointer tooltips, Escape dismissal, a thin native day selector with a visible label/date and keyboard value access, plus a real data-table alternative. Touch verification is synthetic browser input, not physical-device certification. Empty, loading and error states must not resemble an operational graph.
- **Table:** right-aligned Persian headings, visible row separators, isolated identifiers/timestamps, real record status and contextual action. On narrow screens use labeled stacked rows.
- **Buttons:** one purple primary, neutral secondary, red destructive. Default, hover, pressed, keyboard focus, disabled and loading states. Minimum 44px hit targets.
- **Inputs:** explicit labels, consistent borders, correct direction, no blocked paste. Preserve submitted drafts and current validation behavior.
- **Dialogs:** retain the existing native dialog, Escape, focus containment/restoration and confirmation before archive.
- **Notifications:** existing `role=status` success and `role=alert` error feedback; retry controls where the existing request supports retry.
- **Unavailable services:** name the missing capability and reason. Never render fake transactions, plans, subscription health or a successful provider operation.

## Shell, RTL and responsiveness

Desktop: right-hand sidebar (240px), clean topbar, capped main content area, four-column metric grid, larger analytics region beside a narrow system-status region. Real local records and recent activity carry the lower page. Admin and reseller use the same primitives with role-specific labels, metrics and authorized data.

Below 1200px use two metrics per row and stack analysis regions. Below 1024px retain the existing menu dialog in place of the sidebar; the sidebar therefore remains visible at exactly 1024px. Below 768px record tables become labeled stacked rows while retaining headings for assistive technology. Below 640px keep the two-column metric grid, reduce its gap to 12px, hide decorative metric icons, wrap labels and the toolbar, and use 16px gutters. The two-column grid is verified at both 360px and 390px; there is no special single-column breakpoint at 360px. At 360px the chart-period select wraps inside its card. All final 360, 390, 768, 1024 and 1440px images for both roles were inspected; document width equals viewport width in every recorded case. No page-level overflow clipping disguises a broken layout.

Use logical margins/padding and bidi isolation for usernames, email and phone. Dates use Persian `Intl` formatting; daily reporting buckets explicitly use Asia/Tehran. Toman is a display label only until finance is implemented; never convert or infer an unavailable amount.

## Scope and acceptance

Preserve authentication, authorization, CSRF, existing routes/forms/events, quota/version errors, tenant isolation and audit history. The dashboard API may add read-only scoped aggregates; original keys remain compatible. No schema migration, financial mutation or Connectix endpoint is required for this visual change.

The historical redesign build, five browser workflows and three screenshot rounds are recorded in `REDESIGN_AUDIT.md` and `evidence/redesign-validation.json`. Every round captured both roles at the five requested widths, plus loading/error phone states. These results precede the Tailwind/Motion amendment below. Passing a static design checker does not certify production readiness or accessibility.

### Priority of instructions

The owner's supplied light finance reference, Nexora branding, Persian RTL requirement and honest backend data control the system. Third-party skill recommendations may improve craft, but do not select a new theme, introduce a marketing hero, replace business logic, add external providers or authorize fake data. Hallmark is applied in app-screen redesign scope. UI UX Pro Max's search output is advisory and used only where its product/platform result fits. Vercel guidance is applied to interaction, accessibility and React request behavior.

Local registration charts must state that their values are daily creations, not sales, active subscriptions or total population. Show `customers` as non-archived records and `customers_active` as active local record status. Module availability is distinct from a health probe. Neither a static status label nor a successful count fetch certifies Connectix, Telegram, jobs or the database infrastructure as healthy.

## Tailwind and motion amendment — 2026-11-19

The owner's request to connect the whole existing site to Tailwind and enable the proposed animation direction authorizes this implementation. React 19.3.1 and Vite 8.3.8 remain the application architecture. Tailwind CSS and `@tailwindcss/vite` 4.3.5 supply the build integration; `@theme inline` maps the existing semantic tokens, shared `@apply` recipes sit in the component layer and responsive utilities govern the existing login, shell, records, audit, forms, dialogs and overview. Specialized SVG/native-control CSS remains scoped where appropriate. This scope covers existing screens, not unimplemented product modules.

Motion 14.14.0 is the sole animation runtime, using strict `LazyMotion`, `domAnimation` and `m`. The installed Tailwind/Vite-plugin/Motion packages declare MIT licenses. No GSAP, additional UI kit, paid component or framework migration is introduced. UI UX Pro Max guidance informs adaptive gutters, responsive visibility and reduced-motion behavior while retaining the established palette, Persian typography and RTL layout.

| Interaction | Current rule |
|---|---|
| Buttons and field borders | 120ms feedback on explicit properties |
| Incoming screen | 180ms opacity and at most 6px vertical movement |
| Native dialog / mobile drawer | 220ms opacity and at most 6px movement; drawer starts at the RTL logical edge |
| Metric cards | 280ms opacity/6px entrance with 55ms stagger; 3px hover elevation and scale 1.012 |
| Sidebar | 240px to 80px over 200ms on explicit collapse; labels fade/resize over 150ms; no first-mount width tween |
| Dropdowns | 140ms enter/exit through AnimatePresence; Escape closes the open popup before its enclosing dialog |
| Chart data layer | 180ms opacity from 0.35 to 1; 450ms customer-line draw and reseller-line fade; factual values, axes and selection remain immediate |
| Close, logout and replaced content | Ordinary dialogs finish a 220ms inert/aria-hidden exit; chart states finish a single-child exit. Logout and route replacement remove protected content immediately |
| Reduced motion | Immediate entrance, no spatial movement or button-press translation; CSS transitions/animations disabled |

The mobile menu closes when the viewport reaches 1024px, returning to desktop navigation; business-form dialogs retain their normal state. Phone inputs and the report-period selector use 16px text. The mandatory animation continuation was checked on 2026-11-20. Current migration tests, screenshots and performance measurements are recorded separately in [`TAILWIND_MOTION_IMPLEMENTATION.md`](TAILWIND_MOTION_IMPLEMENTATION.md); the three earlier redesign rounds remain historical evidence.

## Deferred route code — 2026-11-20

The initial overview remains eagerly loaded to avoid delaying the LCP route. The records and administrator audit screens are separate Vite chunks loaded on first navigation via React `lazy`/`Suspense`; a bounded status fallback covers the initial route transition. Automated browser checks confirm neither chunk loads on the initial overview and each loads when its route is opened. The mobile menu, native dialog/focus lifecycle and data/API responsibilities remain unchanged.
