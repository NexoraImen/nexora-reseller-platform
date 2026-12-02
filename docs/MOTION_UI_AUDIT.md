# Nexora motion and UI enhancement audit

Date: 2026-11-19. **Audit complete; implementation proposal awaiting owner approval.**
The latest request explicitly asks for the audit and proposed plan first, followed by implementation of the approved direction. This phase changes documentation/evidence only. No animation package, template, source component or paid dependency has been installed.

## Existing project

| Area | Observed implementation | Consequence |
|---|---|---|
| Frontend | React/React DOM 19.3.1; Vite 8.3.8; TypeScript 7.0.2 | Keep the existing SPA; Next.js-specific Server Component instructions are not applicable |
| Styling | `frontend/src/styles.css`, shared tokens, Persian RTL, bundled OFL Vazirmatn | Reuse the system; Tailwind/shadcn migration is unnecessary |
| UI libraries | Lucide React 1.75.0; native controls/tables/dialogs; local SVG chart | Preserve native semantics and existing primitives |
| Navigation | `App` local `screen` state and `navigate`, not URL routing | Animate an incoming screen without adding a router or changing history behavior |
| Data | Django session/CSRF API, scoped records/reporting, abortable requests | Motion must not delay logout, permission changes or error clearing |
| Animation | No Motion/GSAP package; no CSS transitions/keyframes; existing hover/pressed styles | A small motion layer can improve continuity without replacing components |
| Loading | Static metric/chart skeletons with existing loading/error states | Reserve geometry; optional finite loading emphasis, no endless shimmer |
| Tests | Playwright 1.65.1 plus PostgreSQL backend suite | Extend current acceptance scenarios rather than replace them |

`package.json` and lockfile version 3 agree. There are no Next, Tailwind, Motion, framer-motion, GSAP, Lighthouse or web-vitals entries in the current lock. Local tools report Node 24.19.0 and npm 12.2.2.

### Reusable boundaries and callers

- `frontend/src/main.tsx:51` — `Modal` is shared by create/edit, reset, archive and mobile menu. It uses a native portal dialog, `showModal`, initial focus, Escape and focus restoration. Preserve every caller and busy-close guard.
- `main.tsx:420`, `:781` — `Records` and `AuditPage` own filters/pagination/requests. Presentation must not reset drafts or add requests.
- `main.tsx:857`, `:891`, `:972` — `App`, `navigate` and the conditional screen mount are the narrow screen-transition boundary.
- `frontend/src/dashboard.tsx:45`, `:72`, `:300` — `StatCard`, `GrowthChart` and `Overview` already provide the required reuse points.
- `dashboard.tsx:314` — request effect depends on `[days, retry]` and aborts on cleanup. Preserve clearing/error behavior and the chart's `key={days}` reset.
- `frontend/src/api.ts:12` — shared fetch/CSRF handling is outside the presentation change.
- `frontend/src/styles.css:892`, `:1291` — static skeletons and reduced-motion CSS exist. Future pseudo-elements and JavaScript animation require deliberate coverage.

## Findings and opportunities

| Priority | Evidence | Proposed action |
|---|---|---|
| P1 requirement | `frontend/index.html` has no robots metadata; API middleware has no X-Robots-Tag | Add noindex to the dedicated private SPA and API responses; keep authentication authoritative |
| P1 verification | No Lighthouse performance baseline exists | Measure the authenticated production build before and after changes; do not publish an invented score |
| P2 interaction | Hover/pressed styles change instantly; screen/dialog transitions are abrupt | Fast, interruptible feedback and incoming-only screen/dialog entrances |
| P2 motion access | CSS `*` reduced-motion rule does not explicitly cover pseudo-elements; it cannot govern future JS animation | MotionConfig plus explicit reduced-motion behavior and pseudo-element coverage |
| P2 loading | Skeletons are static and actual/report geometry must remain stable | Keep fixed/reserved space, optional two-cycle opacity emphasis while loading |
| P2 charts/metrics | Strong real-data chart exists; no need for a replacement chart or rolling business counters | Short initial series reveal; final Persian values visible immediately |
| Scope safeguard | Shared dialog also hosts mobile navigation | Add a menu-specific presentation only if needed; preserve ordinary centered forms and native focus behavior |

The current light dashboard is already a verified foundation, not a discarded template. Its last recorded bundle is 263.24 kB JS / 80.13 kB gzip and 19.80 kB CSS / 4.57 kB gzip. Those are previous build measurements, not a fresh build from this audit. Prior evidence records 25 backend passes and five browser passes; no suite was rerun here.

## Resource review

Reviewed official documentation, source repositories, installation requirements and actual license files. Free availability does not establish permissive source licensing. Decisions below concern this project; no third-party demo was copied or compiled.

| Requested resource | License/source finding | Compatibility and install cost | Decision |
|---|---|---|---|
| [Animate UI](https://animate-ui.com/docs/installation) | [MIT + Commons Clause](https://github.com/imskyleen/animate-ui/blob/9873c628afdcdb030e74dc2930774a2aa473bd39/LICENSE.md), not plain MIT; current package 2.4.6 | React 19/Motion 14; CLI expects shadcn `components.json` and can rewrite imports/styles for animated headless primitives | Do not install or run migration CLI; existing native dialogs are a better fit |
| [Motion Primitives](https://motion-primitives.com/docs/installation) | [MIT community source](https://github.com/ibelick/motion-primitives/blob/120f64f6ca60348e251f929e9c81f11ccbe45eda/LICENCE.md); separate Pro catalog | Motion, Tailwind and clsx/tailwind-merge conventions; manual copying supported; individual React 19/TS7 examples need review | Pattern reference only; no full install or unnecessary helper stack |
| [Magic UI](https://magicui.design/docs/installation) | [MIT community repository](https://github.com/magicuidesign/magicui/blob/b0b2e4974b1b68cd5278277c6837a27736e20c3a/LICENSE.md); paid Pro is separate | shadcn registry/Tailwind/cn conventions; dependency varies per component | Community inspiration only; no Pro or whole starter |
| [React Bits](https://reactbits.dev/get-started/installation) | [MIT + Commons Clause v1.0](https://github.com/DavidHDev/react-bits/blob/d01aa914dcbe76da8b2923ebf872b5c8b1066e4c/LICENSE.md) | TS-CSS variants can fit Vite without Tailwind; effects can add GSAP/WebGL/other dependencies | Defer code reuse; decorative effect cost and license conditions are unnecessary here |
| [GSAP](https://gsap.com/resources/React/) | [Custom Standard No Charge license](https://gsap.com/community/standard-license/), not permissive MIT | React/Vite/TypeScript compatible; extra engine and optional React integration | Do not install; no justified complex timeline or scroll sequence |
| [Kiranism starter](https://github.com/Kiranism/next-shadcn-dashboard-starter) | [MIT repository](https://raw.githubusercontent.com/Kiranism/next-shadcn-dashboard-starter/main/LICENSE) | Full Next 16/App Router, React 19, Tailwind 4, shadcn, Clerk and many tools; setup clones a new application | Layout reference only; no framework/auth/template transplant |
| [Velora](https://velora.colorlib.com/components/get-started) | [MIT free repository](https://raw.githubusercontent.com/ColorlibHQ/velora-ui/main/LICENSE); [Pro application blocks/dashboard templates excluded](https://github.com/ColorlibHQ/velora-ui) | React 19/Tailwind 4/shadcn registry; source-copy CLI can merge CSS/keyframes and dependencies | Free pattern reference only; no stack migration or paid dashboard blocks |
| [shadcn.io/template](https://www.shadcn.io/template) | Catalog entries have individual author licenses; [proprietary Pro terms](https://www.shadcn.io/license) are separate | Clones the selected author's application; no uniform framework/dependency or license guarantee | Discovery/reference only; no selected component or blanket catalog install |

### Selected animation engine

[Motion core](https://motion.dev/docs/react-installation) is the only proposed new runtime dependency. [Its source license is MIT](https://github.com/motiondivision/motion/blob/53b336a4b39c4843843f886954e4ab19769b507a/LICENSE.md), Vite needs no special configuration, and Tailwind is not required. Official npm metadata observed `motion@14.14.0`, React/React DOM peers `^18.0.0 || ^19.0.0`; the Remix peer is optional. This is compatible at the declared peer-range level with React 19.3.1; actual integration remains to be built/tested after approval.

Motion internally depends on matching `framer-motion`; install only `motion` as a direct dependency. Do not add Remix, a second direct framer-motion choice, GSAP, premium Motion UI or Motion+ AnimateNumber. Use `LazyMotion`/`m` with `domAnimation` if the measured bundle budget permits, following [official bundle guidance](https://motion.dev/docs/react-reduce-bundle-size). Avoid domMax/drag/layout features that this plan does not need. Official size examples are not measured Nexora savings.

Magic UI's inspected NumberTicker formats en-US and starts from zero. Motion Primitives' AnimatedNumber defaults to browser locale and needs React 19 typing review; SlidingNumber introduces measurement/digit machinery. These are not drop-in Persian business counters. Keep actual `fa-IR` values visible immediately, with optional brief visual emphasis rather than fictional intermediate amounts.

Evidence, selected pinned commits, package lookups and the untouched application fingerprint are in [motion-ui-audit.json](evidence/motion-ui-audit.json). Null commits explicitly mean the review did not establish a fixed latest SHA for those sources.

## Proposed design and motion system

Retain the current Nexora light lavender Operate workspace, shield identity, OFL Persian typography and existing 4px spacing scale. Keep white panels, restrained borders, 12px panel/8px control radii and semantic green/amber/red. The latest brief permits a single static low-contrast white-to-lavender header wash; it does not justify animated gradients, glass surfaces, glow or a new palette. This is a proposed amendment to `DESIGN_SYSTEM.md`, not an applied change.

| Token / behavior | Proposed value or rule |
|---|---|
| Feedback | 120ms, explicit properties only |
| Routine incoming content | 180ms, opacity plus at most 6px translation |
| Native overlay entrance | 220ms; no artificial close delay |
| Exit | Immediate security/state removal; optional decorative exit only where semantics remain immediate |
| Ease | `[0.16, 1, 0.3, 1]`; no bounce/elastic |
| Stagger | At most 20ms between four summary items, 60ms total; never delay meaningful text |
| Reduced motion | No spatial movement or stagger; optional opacity at most 80ms, immediate readable state |
| Loading | Optional two opacity cycles, at most 1.2s total; then static skeleton until response |
| Limits | No continuous decorations, scroll choreography, canvas/shader, layout-property tween or permanent will-change |

Motion thesis: acknowledge a change of working context and make state changes legible. One incoming screen treatment and a clear mobile-menu/native-dialog entrance provide continuity; controls use quiet feedback. No repeated scroll reveals, replayed table rows or entire-shell animation. Metric values and authorization outcomes update immediately. The chart gets at most a short initial data-layer reveal; pointer/range changes remain immediate and dates/axes remain stable.

Native dialogs stay native. Entrance-only motion is the first implementation: close guards, Escape, submit behavior, top-layer focus and restoration remain synchronous. Do not retain logged-out/permission-revoked screens through AnimatePresence, wait modes or timers. Keep desktop sidebar fixed; RTL-aware movement applies only to mobile navigation content when useful.

Use [Motion reduced-motion APIs](https://motion.dev/docs/react-accessibility) deliberately: `MotionConfig reducedMotion="user"` disables spatial/layout motion but leaves opacity/color behavior, so test any explicit timing/loop fallback too. CSS pseudo-elements require their own reduced-motion coverage.

## Proposed scope and approval boundary

Implementation phases are specified in [the paired plan](../plans/handoffs/PLAN_motion-ui-audit_2026-11-19.md). Candidate touched files: `frontend/package.json`/lock; `src/main.tsx`; `src/dashboard.tsx`; `src/styles.css`; `index.html`; focused browser tests; design/evidence docs. A private-response robots header may additionally touch `backend/core/middleware.py`, its registration in `backend/config/settings.py` and focused backend tests, without changing authorization or response bodies. Coverage must include the suspended-account early 403 and CSRF failures; placing a header only on TenantMiddleware's normal response branch is insufficient.

Keep API contracts, authentication, routing semantics, form drafts, quota/version/permission handling, chart dates, actual database content and unavailable financial/provider states unchanged. Do not import templates, mock successful API responses, change typography assets, install paid components or migrate frameworks. The current task's approval gate supersedes any older generic permission to continue building: this report is the deliverable to review first.

## Verification plan after approval

1. Record an authenticated **production-build** baseline before app edits, reusing disposable synthetic database/users and loopback services. Do not benchmark only the login page or Vite development compiler.
2. Reuse all current backend/browser acceptance tests; add reduced-motion, rapid menu/dialog open/close, immediate logout/revocation, no duplicate requests and robots metadata/header cases.
3. Run both roles at 1440/1024/768/390px, retaining 360px as a boundary. Test mouse, keyboard and synthetic touch; inspect actual images and normal/reduced-motion filmstrips.
4. Complete at least two visual refinement passes: composition/interaction first, accessibility/mobile/motion polish second. Record findings, edits and captures rather than only a passing overflow assertion.
5. Check page exceptions, console errors and failed network requests. Separate expected deliberate 401/403/error-path tests from unexpected failures. Do not export cookies/tokens in HAR, reports or CLI arguments.
6. Use Lighthouse CLI/library **including Performance**, with temporary authenticated Chrome profiles, a pinned version and fixed settings. The available browser tool's Lighthouse audit excludes performance and cannot meet that requirement by itself.
7. Use Node 24.19.0 with the observed compatible Lighthouse 13.6.0 candidate (Apache-2.0, Node >=22.19). This is measurement tooling, not a proposed app runtime dependency. Inspect/run it only during approved verification.
8. Take three cold-cache runs per role/device profile before and after, keeping cookies/authentication while clearing asset cache. Report medians, raw JSON/HTML, hardware, throttle settings, version and limits. Use the same fixture shape and production build on both sides.

Provisional acceptance targets, not current results: motion-related JS gzip delta <=35 KiB; median Lighthouse Performance >=90 and Accessibility >=95; no regression >3 points from the measured baseline; CLS <=0.1, LCP <=2.5s, TBT <=200ms in the fixed lab setup. If the baseline already misses a target, report it and keep motion from worsening it rather than hiding the result or adding unrelated optimization work. Lighthouse lab metrics do not establish field INP or production-user performance.

### Private indexing

The current application contains no public marketing pages or Next Server Components. Apply `<meta name="robots" content="noindex, nofollow, noarchive">` to this dedicated dashboard SPA, plus consistently applied private API `X-Robots-Tag`. In production the static frontend host must carry the intended HTML policy; Django middleware does not serve Vite HTML. Authentication remains the access boundary. Google's [noindex documentation](https://developers.google.com/search/docs/crawling-indexing/block-indexing) explains metadata/response headers and why robots.txt Disallow alone is insufficient. Expect a private page's SEO indexability check to fail intentionally; do not remove noindex to improve a score. Future public pages need a separate crawlable policy, not a dashboard-wide migration.

## Continuation validation

The resumed checkpoint independently rechecked the source boundaries and all 13 SHA-256 fingerprints in the inherited evidence; every value still matches. It also confirmed that the plan referenced above had not yet been created and completed the missing [plan](../plans/handoffs/PLAN_motion-ui-audit_2026-11-19.md) and [skill-based handoff](../plans/handoffs/HANDOFF_motion-ui-audit_2026-11-19.md). The separate [proposal-validation record](evidence/motion-ui-proposal-validation.json) distinguishes these fresh static/document checks from historical tests and source research. Current Vite preview configuration has no API proxy, so a future authenticated production-build benchmark needs an explicit temporary same-origin API path. No app dependency, source, fixture or runtime configuration changed during this checkpoint.

## Verification limits of this audit

No new package installation, component integration, application build, test suite, browser launch, screenshot capture or Lighthouse run occurred in this phase. Existing screenshots/results are historical baseline evidence, not newly claimed passes. Source/installation/license review is not a complete audit of every upstream dependency or a blanket right to use Pro/catalog content. The inaccessible prior Dribbble image and unimplemented finance/provider/Telegram services remain unchanged constraints.
