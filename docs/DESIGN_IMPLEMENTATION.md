# Design Implementation — Lavender SaaS + Dark Obsidian Dual-Theme Overhaul (2026-11-25)

Status: **Active dual-theme redesign shipped (2026-11-25)** — root [`DESIGN.md`](../DESIGN.md), [`.impeccable/design.json`](../.impeccable/design.json), [`REDESIGN_IMPLEMENTATION_REPORT.md`](REDESIGN_IMPLEMENTATION_REPORT.md), [`PRODUCT.md`](../PRODUCT.md), and [`.impeccable/surfaces/frontend-src-main-tsx.md`](../.impeccable/surfaces/frontend-src-main-tsx.md) document the current shipped **Lavender & Amethyst default (Dribbble 26150398 inspired)** + **Obsidian & Cobalt dark toggle** across `frontend/index.html`, `frontend/public/favicon.svg`, `frontend/src/{motion-ui.tsx,styles.css,main.tsx,login.tsx,dashboard.tsx,records.tsx,audit.tsx,shared-ui.tsx,animated-select.tsx}`. Verified after all Pass 1–3 visual fixes with TypeScript/Vite build (`1.94s`), `impeccable detect --json` (`[]`), and 10/10 Playwright E2E/motion scenarios passing against PostgreSQL (`docs/evidence/browser-tests.json`, `.impeccable/review/*.png`). Connectix, financial/wallet ledger, subscriptions, and Telegram integrations remain unimplemented and honestly marked unavailable pending the next integration phase.

---

# Historical Reference: Design Implementation — Part 2.3

Status: local admin/reseller dashboard redesign implemented and refined through three rendered rounds on 2026-11-19. The full VPN, finance and Telegram product remains incomplete. The shared contract is `DESIGN_SYSTEM.md`; actual rendered findings and verification limits are in `REDESIGN_AUDIT.md`.

## Reference analysis and authority

The mandatory direction is Ghulam / Upnow Studio's [Finance Dashboard design](https://dribbble.com/shots/26150398-Finance-Dashboard-design): light finance workspace, quiet lavender-neutral page, white cards, controlled purple accents, numeric hierarchy, sidebar/header shell and organized analytics/tables. Nexora's name, shield identity, Persian terminology and business content are retained. No reference branding or proprietary illustration is copied.

The reference page supplied the seven requested colors, but the full image remained inaccessible: public retrieval returned HTTP 202/challenge content and the interactive browser reached human verification. No bypass was attempted. The implementation follows the supplied palette and written finance-dashboard contract; close visual or pixel fidelity to the unavailable full image cannot be certified.

The historical dark candidate in `NEXORA_DESIGN_SYSTEM_CANDIDATE.md` is superseded for this work. Part 2.2's absent Connectix seller screenshot is a business-task reference, not the visual authority. The `evidence/ui-*.png` and `evidence/redesign-round*-*.png` files are captures of this application with synthetic disposable records.

## Source and reusable structure

| Source | Responsibility |
|---|---|
| `frontend/src/styles.css` | Shared color, spacing, font, radius and shadow tokens; shell, cards, tables, chart, interaction and RTL/responsive rules |
| `frontend/src/dashboard.tsx` | Reused `StatCard`, accessible `GrowthChart` and role-sensitive `Overview`; service, recent-record, activity and finance-availability sections |
| `frontend/src/main.tsx` | Existing authentication, navigation, forms, record screens and native dialogs; imports the overview |
| `frontend/src/api.ts` | Typed dashboard response and existing CSRF/session handling |
| `frontend/index.html` | Persian/RTL document, light theme color and same-origin font preload |
| `frontend/public/fonts/vazirmatn/` | Bundled variable WOFF2 and OFL license; origin recorded in `evidence/font-source.json` |
| `backend/core/views.py`, `backend/core/serializers.py` | Read-only scoped local reporting response/schema, preserving existing count keys |

The owner's folder layout was suggested, not mandatory. This small application uses one shared stylesheet and shared React primitives, avoiding duplicated page styles or an unrelated component framework. Existing search/status/sort/pagination, permission controls, confirmations, notifications and error-preserved drafts remain real.

## Semantic tokens

All effective values live in the stylesheet's `:root`; both roles use the same system.

| Role | Effective values |
|---|---|
| Reference colors | `#DFDBE5`, `#CAB6C2`, `#B1B3C9`, `#B1676A`, `#A3768B`, `#655FA6`, `#505153` |
| Page/surfaces | `--bg: #F5F3F7`; `--surface: #FFFFFF`; `--surface-2: #F7F5F9`; `--surface-3: #FBFAFC` |
| Text/actions | `--text: #343238`; `--muted: #6A6672`; `--accent: var(--ref-purple)`; hover `#554F91`; white primary-action text |
| Borders/wash | `--border: #E6E1E9`; `--border-2: #D4CEDA`; `--accent-soft: #EFEDF8` |
| Semantic status | Success `#226B50` / `#E8F5EF`; warning `#855507` / `#FFF3D9`; danger `#943E45` / `#F9E9EA` |
| Chart | Purple customer line; dashed plum `#A3768B` reseller line; lavender area, quiet grid, zero baseline |
| Geometry | Panel radius 12px; control radius 8px; space scale 4/8/12/16/20/24/32px; shared restrained shadows |

Purple primarily identifies actions, selected navigation, focus and chart data. Status uses familiar green/amber/red. The original reference rose is not used as a low-contrast small error label. Token contrast calculations and their scope are recorded in the audit.

## Typography and Persian RTL

The stack is `IRANSansX, Vazirmatn, sans-serif`. IRANSansX is optional when installed; no proprietary file is distributed. The licensed Vazirmatn variable WOFF2 is bundled, preloaded, same-origin and uses `font-display: swap`. All ten final role/viewport cases report `fontLoaded: true`; this is not proof that every host selects the same first installed font.

Body text is 14px/1.8; metadata 12–13px; metric figures 30px; chart summary 28px; overview title 26px; chart/record section headings 16px. Unavailable figures use 20px, or 18px on phones. Form inputs and the chart-period select use 16px on phones, with a 44px minimum control height.

HTML declares `lang="fa" dir="rtl"`. Navigation is on the right, headings and cells align naturally and long Persian names wrap. Usernames/email/phone use LTR or bidi isolation. Counts use Persian digits and dates Persian `Intl` formatting. Reporting buckets explicitly use `Asia/Tehran`. Only the chart's chronological x-axis progresses left to right; its controls/table retain Persian labels. Toman is a future finance display label, not an inferred conversion or monetary value.

## Layout and component specifications

- **Shell:** 240px right sidebar at 1024px and above; 68px minimum topbar; main content capped at 1500px and overview at 1260px. Main gutters 32px desktop, 16px below 1024px; vertical padding 24px.
- **Summary cards:** four columns from 1200px; two below, retained at both 360/390px. Desktop padding 20px and minimum height 136px; phone padding 16px and minimum height 148px. Notes wrap and decorative icons hide on phones.
- **Analytics:** large registration chart beside narrower service status; stacked below 1200px. Shared panel padding 24px, reduced to 20px below 640px. The final chart is shorter than round 1 and has a thin neutral day-selector track.
- **Tables:** actual desktop/tablet tables with aligned status/quota/date columns; labeled stacked records below 768px, while headings remain accessible. Both roles share the same row/name/avatar pattern.
- **Actions/states:** one purple contextual action, neutral reload/secondary actions, visible keyboard focus, hover/pressed/disabled states, minimum 44px controls and reduced-motion rules. Existing native dialogs and `role=status`/`role=alert` feedback remain.
- **Mobile navigation:** existing menu dialog replaces sidebar below 1024px. At 360px the chart-period select wraps within its card. A long username truncates safely while menu/logout remain available.

No unintended page-width overflow was observed in the final ten captures. The expandable chart-data table has its own labeled, focusable scroll region.

## Role-specific content and data boundaries

| Area | Administrator | Reseller |
|---|---|---|
| Summary | Reseller total with active note; non-archived customer total with active-record note; unavailable wallet total/platform revenue | Unavailable wallet balance; owned customer total with active-record note; unavailable active VPN subscriptions/monthly revenue |
| Registration analytics | Actual daily customer and reseller creations | Actual daily owned customer creations |
| Recent data | Recent resellers/status/quota; administrator audit activity | Recent owned customers/status; subscription/plan availability |
| Finance area | Sales, recharge requests, transactions and active VPN subscriptions explicitly unavailable | Sales, recent purchases and sales trend explicitly unavailable |
| Service status | Request-derived local-data state; explicit Connectix/Telegram/VPN setup availability | Same honest module-availability pattern, without administrative audit data |

These are four summary cards, not eight separately implemented administrator finance counters. Some local counts are consolidated in notes; missing modules are named in availability rows. Financial graphs/transactions, wallet operations, subscription analytics, plan popularity and pending financial actions have no live implementation.

The chart displays daily creations, not revenue, cumulative population or active-subscription history. `customers` excludes archived local records; `customers_active` is local record status only. Daily creations include records whose status later changed. Backend reporting enforces role/tenant scoping.

The period selector requests actual 7/30/90-day backend reports and aborts obsolete frontend requests. Charts provide pointer tooltips, Escape dismissal, native keyboard day selection with a full-date/value accessible label, visible selected date and a real expandable data table. Empty/loading/transport-error/retry states are distinct. A successful local fetch is evidence of retrieval, not infrastructure health; Connectix and Telegram labels remain explicit module availability.

## Three historical redesign refinement rounds

| Round | Finding and correction | Evidence |
|---|---|---|
| 1 | Established real local reporting, white/lavender shell and licensed Persian font. Actual phone screenshots exposed excessive single-column summary height, a tall analytics region and a range input that resembled progress. | `evidence/redesign-round1-{admin,reseller}-{360,390,768,1024,1440}.png`; `redesign-round1-layouts.json` |
| 2 | Two-column phone summaries, tighter cards/chart and clearer metadata. Long names and labeled phone records fit; the thick purple range still competed with the graph. | Corresponding `redesign-round2-*` captures/matrix |
| 3 | Thin labeled day selector/date, aligned y-axis labels, quieter activity icons, token reuse and Escape dismissal. No material overlap/clipping/page overflow remained in the tested views. | Corresponding `redesign-round3-*` captures/matrix |

All 30 role/width images were opened for visual inspection. Each round also captured phone loading/error states. Final full-suite screenshots contain additional synthetic records relative to earlier isolated runs; none is operational business data.

Historical redesign checks: frontend TypeScript/production build succeeds; five Playwright workflows pass in 31.96s with zero failures/flaky retries/skips; backend PostgreSQL suite reports 25 passed. The final ten-case matrix records RTL, loaded font and `scrollWidth === width`. Browser checks cover existing CRUD/conflict/permission/reset flows, scoped reporting/period filters, chart keyboard/table access and synthetic touch input. Sources: `evidence/browser-tests.json`, `backend-tests.xml` and `redesign-validation.json`. These checks precede the Tailwind/Motion migration and are not its current validation results.

Final Impeccable static source result: `[]` in `evidence/impeccable-final-detect.json`. Final Hallmark static result: 0 FAIL / 3 REFLEX / 0 WARN, narrowly explained in the audit. Neither source scan substitutes for actual image inspection or certifies full accessibility.

## Remaining acceptance limits

The local dashboard visual refinement is complete for the existing application. Full Part 2.3 product acceptance remains open for live finance/provider/subscription/Telegram services and close comparison to an accessible full reference image. No Connectix endpoint, token, VPN configuration, successful payment/transaction or monetary metric is invented. Production deployment, physical-device/cross-browser tests, screen readers and a full accessibility audit remain unverified.

## Tailwind and motion implementation amendment — 2026-11-19

The owner subsequently requested Tailwind throughout the existing site, the proposed animations and responsive implementation using UI UX Pro Max. The 2026-11-20 performance continuation additionally splits the existing Records and Audit screens into Vite lazy chunks. This preserves React 19.3.1/Vite 8.3.8, the light RTL design contract and the existing API/data architecture. It does not migrate to Next.js or add GSAP, another UI kit or paid components.

| Source | Migration responsibility |
|---|---|
| `frontend/package.json`, lockfile, `vite.config.ts` | Installed Tailwind CSS / `@tailwindcss/vite` 4.3.5 and Motion 14.14.0; package metadata declares MIT licenses |
| `frontend/src/styles.css` | Tailwind import, inline semantic theme, shared `@apply` component recipes, responsive native-control/table rules and explicit-property feedback |
| `frontend/src/main.tsx` | Tailwind shell/login/navigation; strict `LazyMotion` / `domAnimation` / `m`, native overlay entrances, responsive menu close and lazy records/audit routing |
| `frontend/src/shared-ui.tsx`, `frontend/src/records.tsx`, `frontend/src/audit.tsx` | Shared modal/field/error primitives; deferred records/forms and audit route modules |
| `frontend/src/dashboard.tsx` | Responsive overview/card/chart/table utilities and a short SVG data-layer opacity entrance |

Screen entrance uses 180ms/6px; native dialogs and the logical-start mobile drawer use 220ms/6px. The mandatory animation continuation on 2026-11-20 adds 280ms/55ms staggered metric entrances, hover/press feedback, sidebar collapse/expand, animated listboxes, chart-line drawing and real exit lifecycles. Chart data fades from opacity 0.35 to 1 in 180ms; the customer stroke draws over 450ms without changing its data points, and the reseller series retains its distinguishing dashed stroke. Ordinary dialogs finish an inert, aria-hidden exit; logout and route replacement remove protected content immediately. Reduced motion disables entrance opacity/spatial animation and pressed-button translation; native focus, Escape and restoration behavior remain in use.

UI UX Pro Max recommendations were limited to matching web concerns: adaptive spacing, breakpoint visibility and reduced motion. The sidebar remains visible from 1024px, and an open mobile menu closes when crossing that breakpoint. Phone form controls, including the chart-period select, now use 16px text. API calls, request cleanup, authentication, roles/permissions, form drafts and unavailable provider/finance states remain within their existing responsibilities.

See [`TAILWIND_MOTION_IMPLEMENTATION.md`](TAILWIND_MOTION_IMPLEMENTATION.md) for this migration's verification and evidence. The three redesign rounds and their measurements above describe the earlier implementation and must not be reused as fresh Tailwind/Motion test results.
