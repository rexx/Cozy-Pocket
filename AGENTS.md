# Cozy Pocket agent guide

Personal React 19 / strict TypeScript expense tracker. The primary client is an iPhone standalone PWA.
Use this file for project rules. Read only the relevant section of [README](README.md) for behavior.
For verification use `$cozy-verify` or open [the repo skill](.agents/skills/cozy-verify/SKILL.md) directly.

## Work and release boundaries

- Confirm scope, inspect the diff and fetch the current base. Check GitHub PRs and checks for live status.
  TODO is a planning index and can lag. Leave unrelated plans and pending branches alone.
- Work in an isolated worktree on a feature branch from origin/main unless a different base was requested.
  Keep changes small. No direct main edits, pushes to main, local main merges or force pushes.
- Run focused checks while iterating and the complete local PR gates before committing.
  Use a descriptive subject and, for nontrivial work, explain choices and outcome in the body.
- Within authorization, push the feature branch, open a draft PR and obtain independent review.
  Respect earlier stopping points such as review-only or push-only. Resolve findings and rerun checks.
- Require green CI and user authorization for a squash merge. Main push triggers automatic staging.
  Verify the exact staged SHA, then complete required real-device and isolated data acceptance.
- Production requires separate explicit approval for the accepted staged SHA. Follow [Pages](docs/pages.md).
  Never infer release, bootstrap, rollback, GAS deployment or Sheet access permission from merge approval.

## Architecture and code

Local first. User writes persist in Dexie before best-effort cloud sync to Google Apps Script (GAS)
and Sheets. Offline writes stay pending. Preserve boot/manual recovery and avoid aggressive retries.

- `App.tsx` coordinates routing, CRUD, shared state and sync. Keep new pages in `components/*Page.tsx`,
  overlays in `*Modal.tsx`, settings in `components/settings/`, data flow in services and reusable hooks.
  Avoid unrelated rewrites. See README section 6.5 for navigation and 6.12 for settings.
- Home is eager. Search, MonthlyStats, Settings, PullReports, SyncStatus and AddTransactionModal are lazy.
  Check `LazyPanel.tsx` and offline precaching before changing chunk boundaries.
- `db.ts` owns transactions, settings and pullReports. `channel.ts` scopes DB and storage keys.
  `services/cloudSyncService.ts` owns sync and the local mock. Preserve both paths.
- Use default Dexie import, explicit Lucide icons, English ASCII code/comments/logs and localized UI.
  Justify any strict typing escape. Gemini only prefills for human confirmation. Its key lives in
  runtime Dexie settings. Never add a build-time key or commit an environment file.

## Isolation before opening the app

- Never use production data, backups, endpoints, profiles or Sheets for testing. Boot can upload pending
  rows automatically. Saving settings can sync immediately. GAS has no deletion path.
- Start with a clean isolated browser profile and unused local port. Before seeding, verify the effective
  channel, database and sync config are empty or mock-only. Use synthetic records and `mock://cloud-sync`.
  Never print secrets. Stop if routing is uncertain. Prefixes do not isolate real data.
- PR previews are mock-only. Staging defaults to mock but can retain a live test connection.
  Same-origin paths share a trust boundary. Never mix production credentials and test profiles.
- Only with explicit authorization and owner-confirmed isolated test deployment may a tester use a
  test Sheet via the separate staging PWA. URL shape cannot prove destination. Disconnect and save after.
  Keep URLs, tokens, API keys and sensitive exports out of repo, chat, logs, screenshots, CI and artifacts.

## Classify before editing

Does the diff write transactions or Sheet rows, change merge decisions, or guard a destructive action?
Include indirect callers, confirmation UI, routing and ID filters. Trace any yes or uncertainty before editing.
For every red change require **independent data review of the diff and manual mock push, pull and conflict**.
Builds and tests cannot establish data safety. Report missing acceptance explicitly and block clearance.

- **R1 Merge** — Preserve `compareLocalAndCloud` and pull writes. Version, then updatedAt, then content.
  Cloud wins differing content on a tie. Protect newer local edits from stale upload acknowledgements.
- **R2 Payload** — Keep `toPayloadItem`, `SyncPayloadItem` in types.ts and GAS fields aligned.
  Never upload local syncStatus or lastSyncError.
- **R3 Sheet I/O** — Preserve SHEET_HEADERS order, loadRecordMap/processGetItems mappings and
  resolveSyncDecision in `docs/google-apps-script-phase1.js`. Never add clear or row deletion.
- **R4 Schema** — Shipped Dexie version stores are immutable. Add a new version and additive migration.
- **R5 Wipes** — Protect commitImport overwrite and resetLocalData in SettingsPage and their dialogs.
  Fail closed on cancel/error. Preserve CSV snapshot checks, rejection guards and atomic clear/write.
  Reset removes channel data and credentials. Recovery needs credentials again.
- **R6 Identity** — Preserve unique transaction IDs (millisecond strings for normal creates) and
  version/updatedAt bumps on edits across all write paths, including bulk operations.
- **R7 Time** — Use `toEpochSeconds` in time.ts for transaction timestamps. Preserve minute precision
  and readableDateTime consistency. Do not confuse timestamp seconds with millisecond metadata.

Treat sample deletion (`sample-tx-`), mock fixtures (`mock-demo-` in real Dexie), irreversible rename
merges, CSV validation, backup credentials and confirm semantics as sensitive even outside red paths.
Use joinTags for deterministic space-separated exact tokens. Merchant renames update matching rows.
Sheet version history is a last resort. IndexedDB has no equivalent.
See [risk rationale](docs/todo-references/data-risk-guardrails.md) and [sync spec](docs/cloud-sync-specification.md).

## iPhone and verification

- Before layout work read [PWA incidents](docs/pwa-layout-gotchas.md) and relevant file history.
  Keep production headers `#1a1c2c`. Only non-production headers use channel colors and labels.
  Do not introduce `viewport-fit=cover` or `env(safe-area-inset-*)`.
  Preserve standalone behavior over desktop appearance and production base `/Cozy-Pocket/`.
- Keep service worker autoUpdate and offline startup. See [offline](docs/pwa-offline-implementation.md)
  and [icon constraints](docs/app-icon-ios-liquid-glass.md) before PWA or artwork edits.
- Verify user-facing changes through the actual entry point and inspect resulting state.
  Require iPhone standalone acceptance for touch, chrome, layout and offline lifecycle changes.
- Node 24 PR gates live in [.github/workflows/guardrails.yml](.github/workflows/guardrails.yml).
  Run the full sequence in the skill even for docs. Report base/head, risk, evidence, gaps and next step.

## On-demand references

- README sections 6.1, 6.10–13 and 9 cover CSV, tags, merchants, settings, backup and sync triggers.
- [Feedback inventory](docs/user-feedback-inventory.md) covers dialogs, inline status and toasts.
- [Contributor notes](docs/agent-workflow.md) cover planning, document lifecycle and optional Claude tools.
