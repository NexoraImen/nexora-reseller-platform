# Nexora Design System — Portable Brief for an AI Builder

**Purpose:** Attach this entire Markdown file to the AI building your new website.
**Extracted:** 2026-10-27. **Source:** Nexora 2.4.1, commit `87b65018872edc7f5bdbb5624b4b9fd90065a6e6`.
**Default:** Persian RTL, dark neutral surfaces, blue actions, compact product UI.

This file is standalone: repository access is unnecessary. It specifies visual language and interaction behavior, not Nexora's VPN functionality. No credentials, server addresses or customer records are included.

## 1. Contract for the receiving AI

Implement the new product brief using this design system. Preserve its palette, typography, geometry, density and action hierarchy. Build shared token-based components before assembling pages. Include responsive, keyboard, loading, empty and error states. Use the new site's name/content; do not add VPN, Telegram, subscription or accounting features unless requested.

Evidence labels:
- **Extracted:** Actual Nexora values/patterns, including later CSS overrides.
- **Adaptation:** A clean implementation recommendation for the new site.
- **Acceptance:** A requirement to verify, not a claim that every existing Nexora screen already satisfies it.

Use a single coherent stylesheet. Do not copy the source's historical cascade of overrides or introduce an unrelated UI kit appearance.

## 2. Visual identity

A calm, modern, serious operations interface: near-black background, opaque charcoal panels, quiet hairline borders, soft rectangular corners and restrained elevation. Blue establishes the primary action and selected navigation. Cyan distinguishes a secondary data series. Green/amber/red indicate status through small badges or accents. Rows and aligned tables carry repeated information. Gradients and background glow support the brand without dominating the content.

| Preserve | Avoid |
|---|---|
| Opaque surfaces and subtle depth | Glass blur on every card |
| Blue action hierarchy | Several competing primary colors |
| Short labels and local actions | Walls of explanatory text |
| Compact rows and intentional space | Large empty KPI cards above every list |
| Outline icons | Emoji as the main icon system |
| One subtle entrance | Layered slide/stagger effects |
| Soft rectangles | Every control becoming a pill |
| Realistic populated states | Empty-only demonstration screens |

This is a custom system; matching it does not require installing shadcn/ui, Material UI or Ant Design.

## 3. Effective palette

These are the **final effective dark tokens**, not the older blue-heavy foundation at the beginning of Nexora's stylesheet.

| Token | Value | Role |
|---|---|---|
| `--bg` | `#080A10` | Application background |
| `--surface` | `#10131A` | Card/modal surface |
| `--surface-2` | `#151923` | Secondary/raised region |
| `--surface-3` | `#0C0F15` | Input well/nested content |
| `--text` | `#EDF2F9` | Primary text |
| `--dim` | `#8A98AC` | Secondary text/control |
| `--muted` | `#94A3B8` | Labels, hints and metadata |
| `--border` | White at 7.5% | Quiet border |
| `--border-2` | White at 13% | Stronger border |
| `--accent` | `#2B7FD6` | Action blue |
| `--accent-2` | `#5AA9E6` | Highlight/gradient endpoint |
| `--cy` | `#2DD4BF` | Secondary data series |
| `--ok` | `#34D399` | Success/healthy |
| `--warn` | `#FBBF24` | Warning/review |
| `--danger` | `#F87171` | Error/destructive |
| `--purple` | `#A78BFA` | Optional tertiary/category accent |

Surface numbers describe roles; they are not a requirement to nest several cards.

### Semantic shades

| Suffix | Use |
|---|---|
| `wash` | Subtle row background |
| `soft` | Chip/badge fill |
| `fill` | Stronger soft fill/hover |
| `line` | Border |
| `edge` | Emphasized boundary/focus/error |

Green/amber/red use alpha .07/.12/.20/.30/.42. Blue/cyan have specific line/edge values in the token block. Purple supplies the smaller set actually defined in source. Use `--hair-1..4` for light neutral overlays and `--scrim-1..4` for black overlays. Define raw RGBA only in tokens, not repeatedly inside components.

### Optional light reference

Nexora's mini app defines the following light palette. This is not a certification that the full admin interface has a complete light theme.

| Role | Value |
|---|---|
| Background | `#EEF3FA` |
| Surface / surface-2 / surface-3 | `#FFFFFF` / `#F7FAFE` / `#EAF1F9` |
| Text / dim / muted | `#0B1420` / `#41536B` / `#5F7288` |
| Border / stronger border | `rgba(11,20,32,.12)` / `rgba(11,20,32,.20)` |

Dark is the default. Add a theme switch only if the new brief calls for it. If light mode is built, remap semantic foregrounds, overlays and shadows and test actual contrast; changing only the background is insufficient.

## 4. Ready-to-use tokens

The source tokens below are extracted after all plain `:root` overrides in source order. The last alias group centralizes observed component values for a clean new implementation; those alias names are **adaptations**, not original source identifiers.

```css
:root {
  /* Effective dark foundations */
  --bg: #080A10;
  --surface: #10131A;
  --surface-2: #151923;
  --surface-3: #0C0F15;
  --border: rgba(255, 255, 255, 0.075);
  --border-2: rgba(255, 255, 255, 0.13);
  --text: #EDF2F9;
  --dim: #8A98AC;
  --muted: #94A3B8;

  /* Brand and data accents */
  --accent: #2B7FD6;
  --accent-2: #5AA9E6;
  --accent-rgb: 43, 127, 214;
  --accent-deep: #1F6FBF;
  --on-accent: #06090F;
  --on-accent-hi: #FFFFFF;
  --cy: #2DD4BF;
  --cy-2: #14B8A6;
  --on-cy: #06090F;
  --purple: #A78BFA;
  --ok: #34D399;
  --warn: #FBBF24;
  --danger: #F87171;

  /* Semantic status steps */
  --ok-wash: rgba(52, 211, 153, 0.07);
  --ok-soft: rgba(52, 211, 153, 0.12);
  --ok-fill: rgba(52, 211, 153, 0.20);
  --ok-line: rgba(52, 211, 153, 0.30);
  --ok-edge: rgba(52, 211, 153, 0.42);
  --warn-wash: rgba(251, 191, 36, 0.07);
  --warn-soft: rgba(251, 191, 36, 0.12);
  --warn-fill: rgba(251, 191, 36, 0.20);
  --warn-line: rgba(251, 191, 36, 0.30);
  --warn-edge: rgba(251, 191, 36, 0.42);
  --danger-wash: rgba(248, 113, 113, 0.07);
  --danger-soft: rgba(248, 113, 113, 0.12);
  --danger-fill: rgba(248, 113, 113, 0.20);
  --danger-line: rgba(248, 113, 113, 0.30);
  --danger-edge: rgba(248, 113, 113, 0.42);
  --accent-wash: rgba(43, 127, 214, 0.07);
  --accent-soft: rgba(43, 127, 214, 0.12);
  --accent-fill: rgba(43, 127, 214, 0.20);
  --accent-line: rgba(90, 169, 230, 0.40);
  --accent-edge: rgba(90, 169, 230, 0.55);
  --cy-wash: rgba(45, 212, 191, 0.07);
  --cy-soft: rgba(45, 212, 191, 0.12);
  --cy-fill: rgba(45, 212, 191, 0.20);
  --cy-line: rgba(45, 212, 191, 0.30);
  --cy-edge: rgba(45, 212, 191, 0.45);
  --purple-soft: rgba(167, 139, 250, 0.12);
  --purple-line: rgba(167, 139, 250, 0.30);

  /* Neutral overlays */
  --hair-1: rgba(255, 255, 255, 0.04);
  --hair-2: rgba(255, 255, 255, 0.07);
  --hair-3: rgba(255, 255, 255, 0.12);
  --hair-4: rgba(255, 255, 255, 0.20);
  --scrim-1: rgba(0, 0, 0, 0.20);
  --scrim-2: rgba(0, 0, 0, 0.40);
  --scrim-3: rgba(0, 0, 0, 0.62);
  --scrim-4: rgba(0, 0, 0, 0.80);
  --veil: rgba(3, 6, 12, 0.84);
  --toast-bg: rgba(19, 28, 46, 0.92);
  --toast-err: #3F1414;

  /* Geometry and spacing */
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;
  --card-pad: 15px;
  --r-s: 9px;
  --r-m: 12px;
  --r-l: 16px;
  --r-xl: 22px;
  --side-w: 236px;
  --side-min: 68px;

  /* Typography */
  --sans: "IRANSansX", "Vazirmatn", sans-serif;
  --mono: ui-monospace, "Cascadia Mono", "Segoe UI Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", "IRANSansX", monospace;
  --num: "IRANSansX", ui-monospace, Consolas, monospace;

  /* Elevation and motion */
  --e-1: 0 1px 2px rgba(0, 0, 0, 0.30);
  --e-2: 0 8px 28px -12px rgba(0, 0, 0, 0.70);
  --e-3: 0 32px 80px -24px rgba(0, 0, 0, 0.85);
  --m-fast: 130ms;
  --m-base: 220ms;
  --m-slow: 420ms;
  --sp-snappy: cubic-bezier(.22, 1, .36, 1);
  --sp-soft: cubic-bezier(.33, 1, .68, 1);
  --sp-inout: cubic-bezier(.65, 0, .35, 1);

  /* Adapted aliases: observed values centralized for the new project. */
  --radius-input: 10px;
  --radius-button: 11px;
  --focus-ring: var(--accent-soft);
  --card-shadow: 0 1px 0 rgba(255, 255, 255, .03) inset, 0 12px 32px -22px rgba(0, 0, 0, .8);
}
```

Use these tokens from components and map any Tailwind colors, spacing, radius and shadows back to the same variables. Do not maintain a second palette.

## 5. Typography and RTL

**Extracted:** Main family is IRANSansX, with Vazirmatn/sans-serif fallbacks. Source bundles local regular 400 and bold 700 WOFF files with `font-display: swap`; font files are not included in this Markdown. Supply fonts with appropriate usage rights or retain the fallback stack. Do not depend on a font CDN.

| Role | Source-aligned size | Treatment |
|---|---|---|
| Page title | 19px | Bold; source sometimes requests 800 |
| Modal title | 16px | Bold |
| Card/section title | 13.5–14px | Semibold/bold visual emphasis |
| Main UI text | 13–14px | Regular |
| Field label | 12.5px | Close to input |
| Helper/description | 12–12.5px | Readable secondary text |
| Fine metadata | 11–12px | Short, not essential paragraphs |
| KPI number | 22px; 17px for long values | Bold tabular numbers |
| StatStrip number | 19px | Compact numerical context |

Use available font weights rather than silently depending on synthetic 600/800 faces. Body descriptions generally need line-height 1.6–1.8. Never stretch Persian words with letter spacing.

- Default Persian document: `<html lang="fa" dir="rtl">`.
- Use logical CSS: `padding-inline`, `margin-inline-start`, `border-inline-start`.
- Email, URL, code and API-key inputs get `dir="ltr"`; isolate mixed text with `<bdi>` or `unicode-bidi: isolate`.
- Preserve the raw characters of copyable technical identifiers.
- Persian numbers use `--num` and `font-variant-numeric: tabular-nums`; Persian paragraphs never use monospace.
- Normalize Persian/Arabic digit input to ASCII before numeric parsing/storage.
- Show currency and units explicitly. Missing data must not become a misleading zero.
- Persian date inputs should use a Jalali picker, while application data retains an unambiguous date representation.

## 6. Spacing and geometry

| Element | Extracted baseline |
|---|---|
| Spacing scale | 8 / 12 / 16 / 24 / 32px; 4–6px micro gaps |
| Peer block gap | 12px |
| Standard / compact card padding | 15 / 13px |
| Field bottom margin | 10px |
| Label/input and helper gaps | 5px / 4px |
| Input padding | 8px vertical, 12px horizontal |
| Page gutters | About 16px mobile, 22–26px desktop variants |
| Card / input / primary button radius | 16 / 10 / 11px |
| General radius scale | 9 / 12 / 16 / 22px |
| Sidebar / collapsed sidebar | 236 / 68px |
| Desktop compact topbar | Minimum 56px |
| Short modal | `min(440px, 94vw)` |
| KPI tile | Minimum about 104px |

Long Persian labels and enlarged text may increase real heights. Do not clip content to meet a number.

### Density rules

1. Page title appears once; topbar shows breadcrumbs/context.
2. A list uses a compact StatStrip, not a wall of large statistics tiles.
3. Repeated records use aligned rows/tables with nearby actions.
4. Warnings start with one short summary; detailed reasons live behind an explicit disclosure.
5. Show save where editable/dirty data exists, not on every read-only page.
6. Group related controls by user task; keep advanced options clearly labeled and collapsible.
7. Use space to separate tasks, not to decorate one-line items with oversized containers.
8. Passive KPI tiles should not lift like clickable cards.
9. Preserve essential data and controls while reducing repetition.

## 7. Layout and responsive contract

**Extracted shell:** Right-side RTL navigation, task groups, scrollable sidebar and sticky topbar. Cards stay opaque; the topbar may use restrained blur. Source has a 1500px main-content cap in one large-screen variant, not a universal fixed width.

| Width | Source-aligned behavior |
|---|---|
| Below 640px | Forms and action groups wrap safely |
| Below 768px | Dense records reflow; StatStrip may become two columns |
| Below 1024px | Sidebar becomes an off-canvas drawer |
| 1024–1279px | Reduced desktop/tablet gutters |
| 1280px+ | Full desktop layout |

Consolidate component-specific breakpoints in the new codebase rather than reproducing historical overrides.

- Grid tracks use `minmax(0, 1fr)`; shrinking children use `min-width: 0`.
- No document-wide horizontal overflow. Wide comparison tables may use a deliberate labeled scroll region.
- A mobile record keeps its essential state/value/action or a clear details action; do not silently discard important information.
- Sidebar closes after mobile navigation and offers an accessible close action.
- Modals keep header/footer reachable while the body scrolls inside the viewport.
- Respect `env(safe-area-inset-*)` and on-screen keyboards for fixed bars and chat/forms.
- Source touch rules include 36px icon controls and 40px navigation targets.
- **Adaptation:** Use 44×44px touch hit areas for new controls, even with small visible icons.
- **Adaptation:** Use 16px input text on touch devices where needed to avoid browser zoom; keep compact desktop typography.

## 8. Component inventory

| Component | Visual contract | Behavior contract |
|---|---|---|
| Primary button | Blue gradient, 11px radius, bold ink | One clear main action; stable loading state |
| Secondary button | Neutral soft fill/border | Quiet supporting action; visible hover/focus |
| Destructive action | Restrained red | Name affected object; confirm meaningful destructive changes |
| Icon button | Consistent outline family | Explicit accessible name; tooltip is supplementary |
| Field/input/select/textarea | Recessed surface, thin border, subtle focus ring | Persistent label, correct direction, local errors, preserved input |
| Toggle | Neutral off, blue on | Boolean state and keyboard/accessible switch semantics |
| Number stepper | Compact minus/value/plus | Bounds and useful typed entry; slider optional |
| Card | Opaque surface, 16px corners, subtle shadow | One task/group; avoid nested-card chains |
| SectionHead | One title, optional concise description/action | Wrap without overflow or duplicate heading |
| Tabs/Segmented | Compact, obvious active option | Keyboard behavior and named selected state |
| Status chip | Small semantic pill | Text/icon plus color; unknown state handled |
| StatStrip | Shared strip and fine separators | Context above lists; compact mobile layout |
| StatTile | About 104px minimum, restrained accent | Dashboard overview rather than every list |
| Table/record row | Aligned columns and local actions | Filters, sort, selection and numbered pages |
| Disclosure/InfoBox | Short summary, optional details | Explicit expanded state; usable on touch |
| Empty/error state | Concise copy and relevant action | Distinguish empty, filtered, unauthorized and failed |
| Toast | Small floating feedback | Useful announcement; not the only place for form errors |
| Modal | Opaque panel, dim backdrop, subtle depth | Portal, focus trap, Escape and focus restoration |
| Tooltip | Small bounded surface | Keyboard/touch alternative; no page overflow |

### Forms, navigation and records

- Labels remain visible; placeholders are only examples.
- Indicate optional/required fields. Validate at meaningful interactions and preserve values after failure.
- Display dirty/saving/saved state where work could be lost.
- Disable duplicate consequential submissions and explain the current operation.
- Search and filters sit next to the list they affect, with visible state/reset.
- Use numbered pagination with range/count; no endless “load more” for business records.
- Keep secrets masked and out of URLs, logs, screenshots and sample data.
- Show product-relevant explanations rather than implementation jargon.
- Never hide an action behind hover-only content.

### Dialogs and layering

Source uses `createPortal(..., document.body)` because animated/transformed ancestors can trap fixed overlays. Preserve that behavior in React.

**Acceptance:** Dialog has an accessible title, dialog semantics, focus containment, Escape handling and focus restoration. Prevent background interaction while open. Define one coherent layering scale. Source examples put sticky bars around 30, drawers around 60 and modal layers around 100; these are examples, not a complete audited z-index scheme.

## 9. Loading and feedback states

| State | Required presentation |
|---|---|
| First load | Layout-shaped skeleton or concise pending state |
| Fast response | Avoid flashing an unnecessary skeleton |
| Refresh | Preserve useful existing content where safe |
| Empty | Explain absence and offer relevant first action |
| No filter match | Keep filters and provide reset |
| Request error | Actionable message and retry; no fabricated zero totals |
| Partial failure | Preserve working text/actions; identify unavailable part |
| Saving | Stable progress state; duplicate submission blocked |
| Saved | Explicit confirmation and dirty state cleared |
| Uncertain send/payment | Honest pending/review state; no blind replay or false success |

The source delays one skeleton path by about 180ms and uses a short replacement fade. This is a technique, not a universal wait before all requests. Persian messages should explain what happened and the next useful action; never render raw API error objects.

## 10. Icons, images and charts

- Use one outline icon family; source uses Lucide React.
- Inline icons are commonly 14–16px; navigation/action icons about 18–20px.
- Pair ambiguous icons with labels. Do not decorate every text line with an icon box.
- Blue/cyan separate chart series; keep labels/legend and numerical context.
- Give meaningful images alt text; decorative ones use empty alt.
- Reserve image geometry to prevent layout shift and keep media bounded.
- Image failure must leave record text, status, price and actions usable.
- Use a very subtle static blue/cyan page glow; standard data panels stay calm.
- A new brand can retain this grammar without copying the Nexora logo.

## 11. Motion and performance

**Extracted:** 130ms fast, 220ms base, 420ms slow. Snappy easing is `cubic-bezier(.22,1,.36,1)`. Later page entrance fades over roughly 300ms with only 4px movement; inner groups favor opacity.

- Respect `prefers-reduced-motion`; remove nonessential pulse/transform effects.
- Do not move the page, section and every card simultaneously.
- Hover lift is reserved for clickable content.
- Prefer opacity/transform over layout animation and name transition properties rather than `transition: all`.
- Small topbar/modal blur is acceptable; full-grid blur layers are unnecessary GPU work.
- Load fonts locally with swap behavior and bound/paginate expensive content.
- Animation must not delay input, navigation or feedback.

## 12. Accessibility acceptance

These are new-site requirements, not a claim that every Nexora screen is already certified.

- Measure actual color pairs, including both gradient endpoints and every implemented theme.
- Target 4.5:1 ordinary text, 3:1 qualifying large text and relevant non-text indicators.
- Verify muted text, error states and visible keyboard focus.
- Use semantic headings, landmarks, buttons, labels and correct selected/expanded/pressed states.
- All essential operations work by keyboard. Focus remains visible and is restored after dialogs.
- Icon controls have accessible names; no color-only status or hover-only essential content.
- Support zoom, long Persian labels, safe areas and touch-sized targets.
- Announce asynchronous feedback appropriately without repeated interruption.

## 13. Implementation architecture

**Observed source stack:** React/React DOM 18.3.1, Vite 5.4.11, Tailwind CSS 3.4.17, Lucide React 0.383.0, shared custom UI primitives and lightweight SVG charts.

These versions describe the source baseline; they are not instructions to install historical releases. Use the new project's supported toolchain. The visual system does not require Nexora's FastAPI backend or VPN infrastructure.

With an existing app, retain its framework/primitives unless the user requests a change. Separate tokens, shared components, layout and domain pages. Map Tailwind utilities to CSS variables. Keep formatting/business values in shared logic, not repeated page formulas. Use platform/project capabilities before adding a dependency for a small behavior.

```text
src/
  styles/tokens.css
  styles/components.css
  ui/       # Button, Field, Card, Status, Modal, Pager
  layout/   # Shell, Sidebar, Topbar
  pages/    # New product's actual pages
  lib/      # Formatting and application helpers
```

## 14. Minimal styling reference

**Adaptation:** This shows token consumption, not a complete component library or accessibility implementation. The additional geometry aliases are defined in the token block. Input/button 40px heights are clean new-site baselines, not fixed heights of all existing controls.

```css
html { color-scheme: dark; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--sans);
  font-size: 14px;
  line-height: 1.7;
}
button, input, select, textarea { font: inherit; }
.ds-stack { display: grid; gap: var(--space-3); }
.ds-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.ds-card {
  min-width: 0;
  padding: var(--card-pad);
  border: 1px solid var(--border);
  border-radius: var(--r-l);
  background: var(--surface);
  box-shadow: var(--card-shadow);
}
.ds-button {
  min-height: 40px;
  padding: 8px 14px;
  border: 1px solid transparent;
  border-radius: var(--radius-button);
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: var(--on-accent);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--m-fast) var(--sp-snappy), filter var(--m-fast) linear;
}
.ds-button:hover:not(:disabled) { filter: brightness(1.08); }
.ds-button:active:not(:disabled) { transform: translateY(1px); }
.ds-button:disabled { opacity: .35; cursor: not-allowed; }
.ds-button--secondary {
  background: var(--hair-1);
  border-color: var(--border-2);
  color: var(--text);
}
.ds-button--danger {
  background: var(--danger-soft);
  border-color: var(--danger-line);
  color: var(--danger);
}
.ds-field { display: grid; gap: 5px; margin-block-end: 10px; }
.ds-field > label { color: var(--muted); font-size: 12.5px; }
.ds-input {
  box-sizing: border-box;
  width: 100%; min-width: 0; min-height: 40px;
  padding: 8px 12px;
  color: var(--text);
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-input);
  font-size: 13px;
}
.ds-input::placeholder { color: var(--muted); }
.ds-input[aria-invalid="true"] { border-color: var(--danger-edge); }
.ds-input:disabled { opacity: .5; cursor: not-allowed; }
.ds-button:focus-visible, .ds-input:focus-visible {
  outline: 2px solid var(--accent-2);
  outline-offset: 2px;
  box-shadow: 0 0 0 3px var(--focus-ring);
}
.ds-number { font-family: var(--num); font-variant-numeric: tabular-nums; }
.ds-technical { font-family: var(--mono); direction: ltr; unicode-bidi: isolate; }
@media (max-width: 767.98px) {
  .ds-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (pointer: coarse) {
  .ds-button { min-height: 44px; }
  .ds-input { min-height: 44px; font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .ds-button { transition: none; }
  .ds-button:active:not(:disabled) { transform: none; }
}
```

Link labels with `for`/`id`, helper/error text with `aria-describedby`, and provide actual loading/disabled semantics in markup. CSS does not supply those behaviors. Ensure the selected font assets are available before expecting the source typography.

## 15. Adapt to the new website type

- **Admin/dashboard:** Compact shell, grouped navigation, StatStrip, local row actions, numbered pagination and task-oriented forms.
- **Marketing site:** Preserve colors/type/buttons/corners but allow more separation between major sections and a larger hero. As an adaptation, 32–48px desktop and 24–32px mobile hero text can be a starting range; test actual copy. Do not force a public landing page into a dense admin table.
- **Store/customer portal:** Prioritize browsing, understandable prices and a short checkout. Cards compare distinct products; rows review repeated transactions. No VPN fields unless requested.
- **Mobile-first/embedded:** Preserve grammar, simplify navigation and handle safe areas/keyboards. Source miniapp templates Aurora/Mono/Bold/Neon are optional separate variants; do not mix all of them into the calm main-panel baseline.

Functionality comes from the new product brief. This file controls appearance and interaction quality, not an invented sitemap.

## 16. Verification checklist

- [ ] Shared palette/geometry/type tokens are used consistently.
- [ ] Every `var(--token)` resolves; raw page-specific color constants are absent.
- [ ] Effective neutral dark palette is used rather than the old blue-heavy base.
- [ ] Realistic populated records, long Persian titles/numbers and visible errors are checked.
- [ ] No duplicate title, redundant save action or oversized KPI wall above a list.
- [ ] No document-wide overflow at 360, 390, 768, 1024 and 1440px.
- [ ] Dialog/drawer, keyboard focus, sorting/filtering and numbered pagination work where provided.
- [ ] Inputs survive errors and consequential duplicate submissions are prevented.
- [ ] Empty/filtered/error/partial/loading states have readable copy and useful actions.
- [ ] RTL and mixed-direction text, Persian numeric entry and date controls work.
- [ ] Actual foreground/gradient/focus contrast is measured for each implemented theme.
- [ ] Touch targets, zoom, safe areas and on-screen keyboard behavior are checked.
- [ ] Reduced motion works and page loading does not repeatedly jump/stagger.
- [ ] Image failures leave essential content/actions usable.
- [ ] No hidden font-CDN requirement or unnecessary dependency was introduced.
- [ ] Build and meaningful interaction/runtime checks pass.
- [ ] Delivery describes actual checks and remaining limitations honestly.

Measure instead of eyeballing: compare `scrollWidth` to viewport width and use `getBoundingClientRect()` for the topbar, first list row and modal bounds. Record viewport, content state and result. Nexora's harness process is evidence of methodology, not a dependency needed by the new site.

## 17. Ready-to-paste prompt

> Use the attached Nexora Design System Markdown as the design contract for my new website. Follow its effective dark palette, Persian RTL typography, compact components, action hierarchy and restrained motion. Build reusable token-based primitives and implement my product requirements. Adapt density to the site type without changing the visual identity. Include mobile, keyboard, loading, empty and error states. Do not copy VPN functionality or the Nexora logo unless requested. Avoid unrelated colors, oversized empty cards, heavy glass effects and decorative animation. Verify with realistic populated data and deliver working code plus the checks performed.

After that paragraph, add your new site's audience, main tasks, pages/content and required integrations. Supply this entire file, not only the color table.

## 18. Provenance and boundaries

| Source in Nexora 2.4.1 | Extracted material |
|---|---|
| `frontend/src/index.css` | Tokens, later neutral palette/compact overrides, geometry, states, motion and responsive patterns |
| `frontend/src/ui/index.jsx` | Field, Toggle, SectionHead, Tabs, Modal, StatTile, StatStrip, Pager and focus/portal patterns |
| `frontend/tailwind.config.js` | Utility mapping to CSS tokens |
| `frontend/src/lib/palette.js` | Tint generation and contrast-aware custom accent behavior |
| `frontend/src/lib/mini-themes.js` | Optional template structure versus color palette |
| `docs/specs/2026-09-27-panel-density.md` | One title, compact rows, restrained statistics and measured density |
| `frontend/package.json` | Historical source stack versions |
| Project conventions | Persian dates, token consistency, pagination and explicit failure states |

No account, license, server or customer details are necessary to reproduce this system. The guide distinguishes source facts from improvements: historical tiny touch targets, unverified contrast and optional miniapp light themes are not silently presented as universally correct. This document is not a new visual/accessibility audit of every existing Nexora screen.
