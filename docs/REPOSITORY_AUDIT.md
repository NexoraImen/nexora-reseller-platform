# Repository and environment audit

Checked 2026-11-18. Workspace: `C:\Users\FrsCo\Documents\ChatGPT\connectix-nexora-panel`.

## Initial state

- Only `.git` existed; zero tracked application files and zero commits.
- Initial branch `master`; no Git remote configured; initial working tree clean.
- No package manifest, Python project, lockfile, migrations, CI, Docker setup, tests, screenshots or application source.
- No existing callers, tests, fixtures, exports or framework to preserve. Assessment reaches only documentation, evidence, project skill directories and the handoff plan.
- User supplied global AGENTS instructions in the conversation: use handoff; use handoffplan when research transitions to construction.
- No screenshot or separate design attachment accompanied the pasted brief. The referenced original-panel screenshot remains missing.

## Tools observed

| Tool | Observation | Meaning |
|---|---|---|
| Agent | Codex desktop, gpt-6.1-sol | Markdown SKILL.md format; client tools available |
| Shell | PowerShell on Windows | Commands and paths must be Windows-safe |
| Python | 3.14.7 | Installed runtime, not approved application target |
| Node | 24.19.0 | Installed runtime, not proof of future dependency compatibility |
| npm | 12.2.2 | Package manager available; no app packages installed |
| Git | 2.55.0.windows.3 | Repository accessible |
| docker | Not on PATH | Does not prove no remote Docker host; no engine inspected |
| psql | Not on PATH | No local/remote PostgreSQL service tested |
| bd | Not on PATH | No beads created; Markdown plan is task tracking |

Evidence: [repository-environment.json](evidence/repository-environment.json). Existing processes and global Git settings were not modified. No secret files, credential stores or sibling backend code were read.

## Design reference

Found and read the entire 18-section portable design document at `C:\Users\FrsCo\Documents\ChatGPT\Nexora-Task\docs\NEXORA_DESIGN_SYSTEM.md`. It identifies source Nexora 2.4.1, commit `87b65018872edc7f5bdbb5624b4b9fd90065a6e6`, extracted 2026-10-27. Copied verbatim to [NEXORA_DESIGN_SYSTEM_CANDIDATE.md](NEXORA_DESIGN_SYSTEM_CANDIDATE.md). This identifies the document's stated provenance; the source commit itself was not validated.

Its palette matches the pasted prompt, but the owner has not confirmed it is the intended attachment. Fonts are not supplied by that Markdown; obtain licensed local IRANSansX assets or use a locally supplied lawful fallback. Do not copy font assets from unrelated projects or add a font-CDN requirement.

Design implications: right sidebar 236px/68px, 56px minimum topbar, compact StatStrip/table density, logical CSS, focus-trapped dialogs, Persian digit normalization, technical identifiers isolated LTR, Jalali display with UTC storage, 44px touch targets and reduced motion. The authoritative product brief outranks candidate styling advice where they conflict, including its ban on fake production data.

## Proposed stack, not existing stack

React + TypeScript + Vite, custom CSS tokens and Lucide; Django/DRF; PostgreSQL; Celery/Redis; pytest/pytest-django; Vitest/Testing Library and Playwright when testable screens exist; Docker Compose for development/staging and an initially single-host deployment if operating requirements permit. Dependency and image versions are selected/pinned only after approval and compatibility verification. Avoid installing frontend UI kits, another ORM, generic repository wrappers or orchestration platforms without a demonstrated need.

## Before foundation

Approve the proposal; determine runtime/hosting and PostgreSQL access; confirm the design contract and fonts; create dependency locks and migrations with repeatable bootstrap instructions. A supported PostgreSQL test service is required for RLS/locking tests; SQLite is not an acceptable substitute. No external connector was connected, no new account access granted, and no cloud resource created during this audit.
