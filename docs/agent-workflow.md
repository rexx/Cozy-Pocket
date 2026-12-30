# Contributor notes

[AGENTS.md](../AGENTS.md) governs safety and authorization. Use [cozy-verify](../.agents/skills/cozy-verify/SKILL.md)
for the check sequence. These notes are for planning and tool-specific troubleshooting.

## Planning and documentation

- For nontrivial work, inspect existing plans before writing one. Record scope, key changes,
  interfaces, UI, tests, assumptions and the intended worktree in a lowercase kebab-case file
  under `docs/todo-references/` and link it from [TODO](../TODO.md) when planning is in scope.
  Keep evaluated deferrals there. Verify live PR, merge and release state against GitHub.
- For changed behavior update the relevant [README](../README.md) section and operations guide.
  Keep release instructions in [Pages](pages.md). Avoid copying current behavior into multiple guides.
- On completion move the plan with git mv to `docs/completed-references/`, rewrite it as a record
  of what shipped and how it was verified, and move its link from TODO to [CHANGELOG](../CHANGELOG.md).
  Existing completed records are historical snapshots. Check for stale links and run npm run docs:check.
- Keep worktrees separate and check pwd and Git HEAD before edits or testing. Use a private node_modules
  for npm ci, which replaces installed packages. Stop only servers you started. Preserve user work.
- Keep AI prefill, validation and mock sync intact when extracting logic. Avoid broad rewrites of App,
  AddTransactionModal or cloudSyncService while making a narrow fix.
- Reset lives under 資料與設定 → 開發工具 → 危險操作. It clears channel keys and the channel DB,
  including credentials, then reloads. Exercise only with disposable isolated data.

## Optional legacy Claude desktop browser

Use these workarounds only when that host provides the preview tools. Other hosts can use their
own browser and a local Vite server. See the [Claude browser skill](../.claude/skills/claude-browser-cozy-pocket/SKILL.md)
for tool mechanics. Apply the current root isolation and PR rules in every host.

- If preview_start needs a launch entry, use the host's main checkout .claude/launch.json locally.
  Choose runtimeExecutable npm and arguments `--prefix <absolute-worktree> run dev -- --port <unused-port> --strictPort`.
  Match the launch port. Check preview_logs for the actual URL. A URL-only entry may fail.
  Navigate from the data URL placeholder via an absolute localhost URL ending in /Cozy-Pocket/.
- Run preview_resize to 390 x 844 again each turn. Offscreen WebViews can report zero geometry.
  Check scrollWidth against innerWidth, long names and cards. Confirm clicks and fills with independent
  DOM or Dexie reads. A scripted click omits trusted pointerdown and mousedown events and cannot
  validate focus retention, drag or touch ordering. Record what still needs Edge or iPhone testing.
- Hidden WebViews can suspend animationend and strand a disabled SweetAlert2 overlay. Inspect visibility,
  popup classes and persisted state before retrying. Bring the view forward before confirming again.
- If changes appear stale, confirm the checkout, service worker and loaded version. Hard-reload or
  unregister only the disposable local worker. Use HMR within a worktree and restart for root changes.
  Stop the temporary server with preview_stop and its serverId.
