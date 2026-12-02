# Tailwind, Motion and responsive implementation — 2026-11-21

The existing dashboard uses real Motion components across pages, cards, navigation, dropdowns, dialogs, charts and controls. Records and audit screen code load only when those screens are opened. The login form now lives in a dedicated module and uses a local Persian font subset; the existing dashboard route and loading behavior remain intact.

## Architecture and dependencies

- Preserved React 19.3.1, TypeScript 7.0.2 and Vite 8.3.8. The app remains the existing React/Vite SPA.
- Verified installed `motion@14.14.0`, `tailwindcss@4.3.5` and `@tailwindcss/vite@4.3.5`; package metadata declares MIT. These packages were already installed. No dependency or paid component was added.
- Motion uses strict `LazyMotion`, `domAnimation`, static `m` exports from `motion/react-m`, and presence/hooks from `motion/react`. Tailwind imports in Vite, maps semantic tokens via `@theme inline`, and uses shared `@apply` recipes plus responsive utilities.
- `main.tsx` eagerly imports the overview and lazy-loads `records.tsx` or `audit.tsx` only after navigation. A bounded Suspense status fallback prevents an empty first navigation while the chunk loads. APIs, record handlers, permission checks, request cancellation, routes and auth are unchanged.
- `shared-ui.tsx` is the existing shared modal, field and error handling used by the main shell and deferred records form; the mobile drawer remains in the shell.
- The private SPA keeps `noindex, nofollow, noarchive`. No Next.js migration, template, GSAP, extra UI kit or Connectix contract was introduced.

UI UX Pro Max was read and the verified React lazy-loading and Vite code-splitting guidance informed the route split. Dashboard eager loading is intentionally retained: deferring that module lowered mobile TBT in some trials but caused material desktop CLS/LCP regression and inconsistent scores, so that experiment was reverted.

## Implemented interactions

| Area | Behavior |
|---|---|
| Page entrances | 180ms opacity with at most 6px vertical movement on existing page navigation. |
| Metric cards | 280ms opacity/6px entrance, 55ms stagger, -3px hover elevation/1.012 scale and 0.99 press feedback; factual values remain unchanged. |
| Sidebar/navigation | Motion width transition 240px ↔ 80px on explicit toggle, animated labels and active marker, restrained hover/press feedback. No first-mount width tween. |
| Dropdowns | 140ms Motion enter/exit, keyboard listbox navigation and focus preservation; Escape dismisses an open popup before it can close the containing form. |
| Dialogs | Native top-layer Motion dialogs with 220ms exit, inert/aria-hidden during exit, existing focus containment/restoration and synchronous busy guards. Logout immediately removes authenticated content. |
| Chart/data | 180ms chart data fade; 450ms actual customer-line draw without mutating API points; the reseller series remains dashed and fades in. Loading/data/error use a single-child `AnimatePresence mode="wait"`. Tooltips animate and remain centered. |
| Controls | Motion press/hover on active controls; reduced-motion handling leaves controls and factual data immediately readable. |

Reduced motion is handled through `MotionConfig reducedMotion="user"`, explicit hook branches and the existing CSS preference rules. No looping decoration or invented counter animation was added. Sidebar width and label resizing are deliberate exceptions to transform/opacity-only movement.

## Responsive behavior

- Desktop sidebar starts at 1024px; the mobile drawer closes across that breakpoint.
- Metrics display two columns on phones and four from 1200px. Analytics stack below 1200px; labeled record rows replace wide tables below 768px.
- Adaptive gutters, 16px phone form/select text, minimum 44px controls, viewport-bounded native dialogs and reserved metric skeleton slots remain intact.
- The records and audit modules are fetched only on first navigation to each page. Playwright verified they are absent from the initial overview's resource list and arrive on the corresponding route.

## Verification

Build: TypeScript and Vite pass. The current-source run passed all nine browser scenarios in 54.25s with zero failures, skipped or flaky tests. They include the existing business workflows, desktop/mobile navigation, actual deferred chunk requests, responsive dialog/form behavior, route transitions, keyboard listboxes, reduced motion, chart state exits, line draw points matching real API data, logout and stable dashboard request counts.

Two earlier visual passes each cover ten role/viewport combinations and 26 screenshots. The current-source Lighthouse run captured 12 authenticated reports and ten layout checks, with 12 PNGs, zero unexpected console errors and zero failed requests in `evidence/mandatory-motion-current-final/`. Motion insertion/exit samples and the latest Playwright report are in `evidence/mandatory-motion-samples-*.json`, `evidence/mandatory-chart-exit-samples-*.json` and `evidence/mandatory-motion-tests.json`.

The final build records 72 library `MODULE_LEVEL_DIRECTIVE` warnings for `use client` directives in this client-only Vite SPA. Backend tests, backend coverage and npm audit were not rerun in this frontend-only continuation; earlier counts are historical.

## Lighthouse results and bundle size

Lighthouse 13.6.0 used three authenticated runs per profile, cold asset cache, preserved cookies, simulated 4G (150ms RTT/1638.4Kbps), CPU slowdown 1 desktop/4 mobile and 1440×1000 / 390×844 viewports. Every report verifies that the expected authenticated dashboard responded.

| Profile | Performance | Accessibility | LCP | CLS | TBT |
|---|---:|---:|---:|---:|---:|
| Admin desktop | 88 | 100 | 2275ms | 0.000082 | 0ms |
| Reseller desktop | 88 | 100 | 2267ms | 0.000082 | 0ms |
| Admin mobile | 98 | 100 | 2281ms | 0 | 4ms |
| Reseller mobile | 98 | 100 | 2280ms | 0 | 13ms |

Before route splitting, authenticated mobile medians were Performance 82/84 and TBT 663/543ms (admin/reseller). The first post-split run measured mobile medians of 98/98 with TBT 31/24ms. This current-source rerun also measures 98/98, with TBT 4/13ms. The historical-baseline regression envelope remains within three points. Desktop Performance ≥90 remains unmet at a median of 88 for both roles. All profiles stay within LCP ≤2.5s, CLS ≤0.1, automated Accessibility ≥95 and TBT ≤200ms in this lab. These are local synthetic results, not field-user metrics or a full accessibility certification.

Gzip level 6: the current initial JS entry is 114,271 bytes. It was 116,535 bytes before the route split, saving 2,264 bytes on the initial dashboard request. The entry is +33.34KiB over the pre-Tailwind 80,132-byte baseline, within the provisional +35KiB initial-entry budget. The deferred `records` and `audit` chunks are 4,230 and 929 bytes compressed. If a user visits both pages, total built JS is 119,430 bytes, +38.38KiB over that baseline; the original whole-bundle +35KiB budget therefore remains exceeded after all chunks are downloaded. CSS is 8,078 bytes compressed.

`evidence/mandatory-motion-validation.json` contains current-source fingerprints (including `login.tsx`), exact medians, byte counts and thresholds. The latest authenticated reports and screenshots are in `evidence/mandatory-motion-current-final/`. It records both the initial entry and total all-routes JS so deferred chunks are not counted as free. The pre-route and desktop-preload/lazy-overview trials are retained in their explicitly named evidence folders; those alternate results are not presented as the final build.

## Preview and reproduction

The existing local preview is `http://127.0.0.1:5173`; backend is `http://127.0.0.1:8000`, PostgreSQL is 55432. Existing workspace accounts/data remain intact. Temporary verification services at 15173/18080/19222 are cleaned by the isolated runner.

Build: `npm.cmd --prefix frontend run build`. Browser regression: `.venv/Scripts/python scripts/local.py exec .venv/Scripts/python .local/ui-enhancement/run.py tests`. The ignored driver phases `round1`, `round2` and `final` overwrite their matching evidence folders; copy existing evidence first. It uses a generated disposable database and removes owner/superuser credentials from the child web-server environment.

Physical devices, Safari/Firefox, screen readers, 200% zoom, field performance and production deployment remain unverified. Backend/provider/payment/finance/Telegram behavior was not expanded by this UI/performance continuation.
