---
name: cozy-verify
description: Verify Cozy Pocket changes during iteration or before commit, PR review or release handoff. Select focused UI, data, GAS, Pages or docs checks and report remaining acceptance. Skip for unrelated projects and pure planning.
---

# Verify Cozy Pocket

Work at the checkout root. Read AGENTS.md first, especially isolation and R1-R7.
Inspect the base-to-head diff and uncommitted changes. Combine applicable paths below.
Use Node 24 and npm ci in a dedicated worktree. Reuse that install while the lockfile is unchanged.
Keep output to failures and totals. Verification does not authorize publishing or accessing credentials.

## During iteration

- **Docs or skill only** — Run `npm run docs:check` and `git diff --check`. For new skills also
  check the tracked path, YAML name/description, referenced files and actual command results.
  The docs checker skips skill bodies. Check discovery in a fresh supported client when available.
- **UI or layout** — Choose the nearest test, e.g. `npm test -- tests/syncStatus.test.jsx`
  or `npm test -- tests/transaction-modal.test.jsx`. For visual-only work inspect the changed
  screen directly. Follow the browser steps below. Include data checks for changed confirm flows.
- **Sync or transaction writes** — Run `npm test -- tests/guardrails.test.mjs tests/uploadAck.test.mjs`.
  Check offline persistence, pending recovery and a newer edit during upload.
- **CSV** — Run `npm test -- tests/csv.test.mjs tests/csvImport.test.mjs`. Use synthetic files.
  Check round trip, duplicate IDs, rejected rows blocking overwrite, concurrent edits and rollback.
- **Backup or reset** — Run `npm test -- tests/resetWarning.test.mjs tests/dialogService.test.mjs`
  for warning and confirmation behavior. These do not prove restore safety. Use an isolated local
  default build for backup (test channels disable it). Check omitted credentials, changed endpoint,
  malformed files, rapid reselection, cancellation, reload and channel isolation with dummy data.
- **GAS** — Run `node scripts/check-gas-columns.mjs` offline. Review field order and merge outcomes.
  Mock sync cannot prove live GAS behavior. Record the owner-authorized isolated staging test Sheet
  check as outstanding until performed for backend changes. Never deploy to verify a diff.
- **CI or Pages** — Run `npm test -- tests/channel.test.mjs` for channel logic. For build, chunk,
  caching or release changes use the build, bundle and local Pages checks below. Compare workflow
  triggers, permissions, trusted refs and artifact selection with docs/pages.md. No live dispatch.

For **every red path**, obtain independent data review and manually exercise mock push, pull and
conflict. Check winning content, IDs, version, pending status and pull report after reload.
Include cancellation and failure paths for destructive actions. Track gaps even if all CI gates pass.

## Browser evidence

Use a fresh profile, unused port and synthetic records only. Confirm effective routing before seeding.
Run `npm run dev -- --port 5200 --strictPort` with an unused port substituted as needed.
For built PWA behavior run `npm run build` then `npm run preview -- --port 5200 --strictPort`
after stopping dev and choosing a fresh port. Open /Cozy-Pocket/ on the reported local origin.
Verify the user entry point at 390 x 844, inspect DOM or persisted state independently and check
console/network errors. For PWA changes verify offline relaunch and lazy routes after SW activation.
Reserve touch, standalone chrome, layout and install/update acceptance for the actual iPhone.
See docs/agent-workflow.md only for Claude desktop preview quirks.

## Before committing

Run all PR gates from .github/workflows/guardrails.yml including for docs. Start with a clean Node 24
install (reuse the same clean npm ci above). Leave PAGES_CHANNEL unset. Run in order and stop on failure.

```sh
npm ci
npm test
node scripts/check-gas-columns.mjs
npm run docs:check
npm run build
npm run bundle:check
node scripts/pages/test.mjs
```

Bundle check is an additional Pages guide check outside the PR workflow. Run it before the local
Pages test, which rebuilds four channels with a temporary repo and simulated API, leaving PR 2 in dist.
Rebuild the intended channel before browser testing. Check the actual GitHub run separately after PR creation.

## Handoff

- Base / head SHA and branch
- Scope / risk including affected R numbers
- Verified commands, results and user-path evidence
- Unverified device, data, review or CI checks
- Next authorized step / blocker
