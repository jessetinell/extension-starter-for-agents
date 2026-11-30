# Changelog

Noteworthy changes to the kit, newest first. It is written for agents deciding whether a
project made from an older version should update, and how. "Kit version and updates" in
`AGENTS.md` describes the procedure; "Maintaining the kit" says what belongs here.

Each entry has:

- **Kind**: `Fix`, `Feature` or `Breaking`.
- **Who needs it**: which projects benefit, so an agent can judge relevance.
- **Files**: what changed.
- **Apply**: steps beyond replacing kit-owned files, or "nothing else".

## 0.2.0 (2026-11-30)

### Kit version and update log

- **Kind**: Feature
- **Who needs it**: every project. Without it a project cannot tell which kit version it
  has or what changed since.
- **Files**: `package.json` (new `starterKit` field), `AGENTS.md` (new sections "Kit version
  and updates" and "Maintaining the kit", first-run step 2), `CHANGELOG.md`, `README.md`,
  `tests/kit.test.mjs`.
- **Apply**: add `"starterKit": { "version": "0.2.0", "repository": "https://github.com/jessetinell/extension-starter-for-agents" }`
  to `package.json`. Do not copy `CHANGELOG.md` or `README.md` into the project. If
  `AGENTS.md` has rules of the project's own, move them under a `## Project notes` heading
  at its end before replacing the rest.

## 0.1.0 (2026-11-30)

First public version. A project with no `starterKit` field in `package.json` was made from it.

- One-shot `npm run build` that reports what the browser acknowledged: mounted, running
  with no matching tab, a feature that threw, or no answer.
- Config-only changes update running features in place; code changes reload the extension
  and re-inject it into open tabs without reloading pages.
- Features registered by a single `feature.json`, with content scripts, per-site bundles
  and host permissions generated from it.
- Scope-owned feature lifecycle (`Scope`, `dom.watch`, `shadowUi`) and `npm run feature:check`.
- Popup and options pages, release build with zip, tests that run without a browser.
