# Engineering skills inventory — current audit

Audit date: 2026-11-19 (UTC metadata timestamps below). Active environment: **OpenAI Codex desktop / codex-cli 0.169.0-alpha.11.1**, Node 24.19.0. Project packages live under `.agents/skills`; user/global plugin packages are separate. Installed instructions are inputs to engineering judgment, not a security or production certification.

## Mandatory repositories

Actual GitHub API observations at discovery time; stars can change. `updated_at` is repository metadata activity; `pushed_at` records source activity. Both are retained rather than treating an updated timestamp as proof of a recent code change.

| Repository | Relevant skill | GitHub stars | Updated at (UTC) | Pushed at (UTC) | Installed | Verified | Agent |
|---|---|---:|---|---|---|---|---|
| nextlevelbuilder/ui-ux-pro-max-skill | UI UX Pro Max + six supported companions | 151,520 | 2026-11-19T09:07:11Z | 2026-11-19T01:04:54Z | Yes; 7 packages | Hashes + entrypoints + Python search | Codex |
| pbakaus/impeccable | Impeccable 4.10.0 / 24 playbooks | 113,120 | 2026-11-19T09:24:29Z | 2026-11-18T23:31:14Z | Yes; 69-file Codex package | Hashes + entrypoint + engine context | Codex |
| Leonxlnx/taste-skill | design-taste-frontend 2.5.1 | 118,639 | 2026-11-19T09:19:00Z | 2026-11-08T21:51:50Z | Yes; 1631-file package | Hashes + entrypoint + copy-lint self-check | Codex |
| Nutlope/hallmark | Hallmark | 57,736 | 2026-11-19T09:03:22Z | 2026-11-11T11:56:16Z | Yes | Hashes + entrypoint + refcheck | Codex |
| vercel-labs/agent-skills | web-design-guidelines | 34,505 | 2026-11-19T08:57:25Z | 2026-11-12T14:09:10Z | Yes; current install reused | All files + entrypoint | Codex |
| vercel-labs/agent-skills | react-best-practices | 34,505 | 2026-11-19T08:57:25Z | 2026-11-12T14:09:10Z | Yes; current install reused | All files + entrypoint | Codex |
| anthropics/skills | frontend-design | 197,427 | 2026-11-19T09:23:46Z | 2026-11-16T14:22:50Z | Yes; 2 files | All files + entrypoint | Codex |

All six mandatory repositories were investigated and their relevant packages are installed or reused. The current project contains **13 SKILL.md packages / 2,237 pinned-source files**: UI UX Pro Max's seven supported packages, Hallmark, Impeccable, Taste, Anthropic frontend-design and the two Vercel packages. Companion banner/slides/asset-generation packages were installed as part of the requested complete UIUX package; their presence does not mean they were applied to this dashboard. Three generated UIUX Python bytecode cache files are excluded from the source-file count.

“Verified” here means the entrypoint can be read by Codex, names/frontmatter are present, and installed bytes match a fixed upstream source. Runtime checks are named separately. Automatic catalog discovery of a new package may require a later turn/session; direct loading by path works now. No claim is made that every installed skill was applied or that the redesign is complete.

## Installation, refs and locations

The built-in OpenAI Codex `skill-installer` was read before use. Its `install-skill-from-github.py` validates paths/archive containment and refuses existing destinations. Selected directories were copied at fixed commits into `.agents/skills`; no upstream npm lifecycle scripts, shell installers, plugin registration, hooks, global configuration, or account connections were executed. No application dependency was added.

| Repository | Fixed commit |
|---|---|
| nextlevelbuilder/ui-ux-pro-max-skill | `2de1134dc4d1cfe112934611ae5803ae17a1bd7e` |
| pbakaus/impeccable | `b49177d32788f2dc585c42831d845dacf1ebed2c` |
| Leonxlnx/taste-skill | `f6b76575f949707b4e3c37cd86cb44b0b98643e8` |
| Nutlope/hallmark | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` |
| vercel-labs/agent-skills | `1a2c79d4e6c4a2283dc2c614b6538cbe1ed5ca62` |
| anthropics/skills | `e4bb5d960d87126ff3b3a8af1a104b7db67560ba` |

Installation used the supported Codex source-copy mechanism below (from the project root):

```powershell
$installer = 'C:/Users/FrsCo/.codex/skills/.system/skill-installer/scripts/install-skill-from-github.py'
.venv/Scripts/python $installer --repo nextlevelbuilder/ui-ux-pro-max-skill --path .claude/skills/ui-ux-pro-max .claude/skills/banner-design .claude/skills/brand .claude/skills/design .claude/skills/design-system .claude/skills/slides .claude/skills/ui-styling --ref 2de1134dc4d1cfe112934611ae5803ae17a1bd7e --dest .agents/skills --method download
.venv/Scripts/python $installer --repo Nutlope/hallmark --path skills/hallmark --ref 04977e15f3dfd6ee4b74c887dac3eb52665d6c92 --dest .agents/skills --method download
.venv/Scripts/python $installer --repo pbakaus/impeccable --path .agents/skills/impeccable --ref b49177d32788f2dc585c42831d845dacf1ebed2c --dest .agents/skills --method download
.venv/Scripts/python $installer --repo Leonxlnx/taste-skill --path skills/taste-skill --name design-taste-frontend --ref f6b76575f949707b4e3c37cd86cb44b0b98643e8 --dest .agents/skills --method download
.venv/Scripts/python $installer --repo anthropics/skills --path skills/frontend-design --ref e4bb5d960d87126ff3b3a8af1a104b7db67560ba --dest .agents/skills --method download
```

Vercel was installed on 2026-11-18 with the same supported installer and ref `1a2c79d4e6c4a2283dc2c614b6538cbe1ed5ca62`; that is still the current upstream commit. All 77 Vercel files match the current tree, so reinstalling was unnecessary.

Load paths are `.agents/skills/{ui-ux-pro-max,hallmark,impeccable,design-taste-frontend,frontend-design,react-best-practices,web-design-guidelines}/SKILL.md`. UIUX companion paths are `banner-design`, `brand`, `design`, `design-system`, `slides`, and `ui-styling`. The runtime-facing Vercel React name is `vercel-react-best-practices`; Taste's runtime name is `design-taste-frontend`.

## Verification and compatibility limits

- **UI UX Pro Max:** Python search succeeded for focus visibility and time-series charts. Its standard-library search needs no new dependency. Source examples use `CLAUDE_PLUGIN_ROOT`; Codex uses the actual project skill path. An off-task dark landing-page recommendation was rejected in favor of the explicit light dashboard brief.
- **Hallmark:** all references passed `refcheck.mjs --errors`. Existing-app guidance applies; marketing hero requirements and optional image-generation helpers do not. Render/image-generation extras were not run for installation verification.
- **Impeccable:** complete Codex package includes 24 command playbooks, including critique, audit, polish, layout, typeset and adapt. Its Windows launcher ran `context --target frontend/src/main.tsx` once with `IMPECCABLE_HOME` set to `.local/impeccable-runtime`. Engine 0.1.27 SHA-256 matched its pinned manifest. No hook, sign-in, doctor repair or live Apply was enabled. Its context lookup did not discover the existing `docs/` context automatically; absence of root PRODUCT.md/DESIGN.md is not absence of an implemented app. The launcher's CMD file is exported as CRLF by GitHub; archive bytes and normalized Git blob both verified. Engine source/binary was not exhaustively security-audited.
- **Taste:** all 1,631 source files installed; Node copy-lint positive/negative fixtures passed. Current 2.5.1 targets company/marketing sites. Its lavender ban, full-screen heroes, randomized palette and mandatory decorative motion conflict with this authorized light lavender Operate dashboard. Only applicable visual composition, equal-edge, truthful content, responsive/a11y and real-browser guidance is selected. No full Taste finish-gate pass is claimed. Claude Stop hooks are not claimed active in Codex.
- **Anthropic frontend-design:** standard two-file Agent Skills package loads directly in Codex. Its subject-specific planning, hierarchy and restraint guidance applies; no Claude plugin command was used.
- **Vercel:** frontend entrypoints load and all package files are verified. Apply React/Vite rules; Next.js/RSC/server-action examples do not justify a framework change. Fetch the linked current Web Interface Guidelines during each actual review.
- User requirements and project security rules take precedence over skill defaults. Installation does not authorize fabricated provider/financial data, destructive production actions, external permissions, or changes to working authentication/API contracts.

Failed attempts are retained, not hidden: UIUX's suggested CLI 2.5.0 was unavailable on the configured npm registry (E404/ETARGET), so the complete pinned source package was installed with Codex's installer. Taste copy-lint does not support `--help`; the inspected parser's supported `--json` syntax then passed a positive/negative fixture check. No required installation remains failed or blocked.

## Additional discovery

No additional package was installed solely to increase the count. Search hits are discovery evidence, not verified Agent Skills. The inspected candidates and every unique result retained in the current additional-discovery record are below; full queries and inspected tree paths remain in the JSON.

| Repository | Stars | Updated at (UTC) | Pushed at (UTC) | Selection / limitation |
|---|---:|---|---|---|
| microsoft/playwright | 100,559 | 2026-11-19T08:44:17Z | 2026-11-19T00:15:07Z | Project already uses the installed Playwright runner and real browser tests; no duplicate skill required. |
| microsoft/playwright-cli | 15,298 | 2026-11-19T08:27:41Z | 2026-11-18T18:50:52Z | Official CLI skill inspected; duplicate browser route for this phase, not installed. |
| supabase/agent-skills | 3,107 | 2026-11-19T08:55:11Z | 2026-11-12T15:32:31Z | PostgreSQL skill inspected; Supabase global plugin already exists, no duplicate. Supabase auth examples do not define this Django/RLS model. |
| openai/skills | 28,835 | 2026-11-19T08:50:20Z | 2026-10-28T17:31:41Z | Built-in skill-installer reused; no extra unrelated package installed. |
| wshobson/agents | 42,682 | 2026-11-19T09:00:20Z | 2026-11-18T13:13:28Z | Dashboard/a11y/Postgres/OpenAPI/security paths inspected; overlap with selected packages, deferred. |
| 0xOpCode/tele-harness | 1 | 2026-10-02T06:30:22Z | 2026-09-25T04:31:32Z | Telegram harness README inspected; no relevant SKILL.md path established, not vetted for production multi-bot use. |
| JPeetz/agent-skills | 19 | 2026-11-18T22:35:08Z | 2026-11-17T15:18:10Z | Telegram/finance/a11y/testing/security paths discovered; no wallet-ledger specialist verified, deferred. |
| msitarzewski/agency-agents | 169,282 | 2026-11-19T09:09:03Z | 2026-11-09T00:27:04Z | RTL search result only; not a verified Persian dashboard skill, not installed. |
| thedaviddias/Front-End-Checklist | 74,778 | 2026-11-19T06:26:02Z | 2026-10-31T05:44:22Z | General frontend checklist; search result only, not installed. |
| HKUDS/Vibe-Trading | 38,513 | 2026-11-19T09:07:33Z | 2026-11-19T04:43:49Z | Trading product; unrelated to this reseller dashboard phase. |
| avelino/awesome-go | 194,733 | 2026-11-19T08:58:24Z | 2026-11-18T00:58:07Z | General Go catalog; wrong stack and not a verified ledger skill. |
| Olshansk/postgres_for_everything | 2,327 | 2026-10-30T23:36:53Z | 2026-04-24T17:29:13Z | PostgreSQL essay/catalog; not a verified accounting skill. |
| amanbolat/awesome-go-with-stars | 862 | 2026-11-18T13:35:52Z | 2026-11-18T23:10:23Z | Generated Go catalog; unrelated, not installed. |
| ripienaar/free-for-dev | 143,174 | 2026-11-19T09:09:33Z | 2026-11-19T08:49:39Z | Services directory; not a multi-tenant skill package. |
| punkpeye/awesome-mcp-servers | 98,174 | 2026-11-19T09:08:59Z | 2026-11-17T05:21:40Z | MCP catalog; no external server/permission added. |
| rohitg00/ai-engineering-from-scratch | 79,553 | 2026-11-19T09:04:18Z | 2026-11-18T10:49:29Z | General learning material; unrelated, not installed. |
| vinta/awesome-python | 335,770 | 2026-11-19T08:57:48Z | 2026-11-17T10:02:01Z | General Python catalog; not an OpenAPI/tenant security skill. |

Dedicated financial-ledger and production multi-bot specialist skill coverage remains unverified. Generic billing/trading tutorials do not fill those gaps. No additional account, MCP server, Telegram token, payment integration or database service was introduced.

## Evidence and historical inventory

- [UIUX / Hallmark audit and complete file manifests](evidence/skill-uiux-hallmark.json).
- [Impeccable / Taste audit, commands, runtime checks and complete file manifests](evidence/skill-impeccable-taste.json).
- [Vercel / Anthropic audit and complete file manifests](evidence/skill-vercel-anthropic.json).
- [Additional discovery metadata, queries, README inspections and fixed trees](evidence/skill-additional-discovery.json).
- [Historical 2026-11-18 assessment with the complete 1,286-entry listing](evidence/HISTORICAL_SKILLS_INVENTORY_2026-11-18.md).
- [Historical raw filesystem inventory with per-entry paths and hashes](evidence/installed-skills.json).

The historical 1,286 entries include duplicate cached versions and unrelated packages; they were never 1,286 unique enabled or applied skills. Current redesign audit, screenshots, three refinement iterations and final regression results are tracked by the active UI task, not certified by this installation inventory.

## 2026-11-25 Dual-Theme & Open-Source Primitive Update

- **Skills verified & actively applied:** `impeccable` (concept-seed, surface contract, `detect --json` `[]`, review/document workflow), `ui-ux-pro-max` (RTL data-density & chart contrast), `design-taste-frontend` (hover micro-interactions and clean ground separation), `hallmark`, `ui-styling`, `frontend-design`, `vercel-react-best-practices` (lazy routes + reduced re-renders), and `web-design-guidelines` (`44px` controls, `16px` mobile inputs, `aria-selected` / `aria-current`).
- **Open-source UI primitive patterns integrated (`frontend/src/motion-ui.tsx`):**
  - **Magic UI `NumberTicker` pattern (MIT license):** adapted into `NumberTicker` using `motion/react` `useMotionValue` + `animate` + Persian `digits()` formatter and `useReducedMotion()` bypass on live KPI cards and chart summary metrics.
  - **Motion Primitives `AnimatedBackground` pattern (MIT license):** adapted into `AnimatedTabs` using shared-layout `m.span layoutId` pills and RTL ArrowLeft/ArrowRight keyboard support on `GrowthChart` (`روند خطی` | `ستونی روزانه`), `Records` quick status filter strip, and `Navigation` active items (`domMax`).
  - **UI/Animation runtime packages (`frontend/package.json`):** `motion@14.14.0` (`LazyMotion` + `domMax`), `lucide-react@1.75.0`, `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5` (all permissive MIT licenses; zero paid or unused UI-kit dependencies added).
