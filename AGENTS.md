# Agent instructions

This is a Manifest V3 browser extension. You change it by editing `src/`, running one
command, and reading what the browser reports back.

## First run

Use this when the user asks for an extension built from this kit and it is not yet
installed in their browser. Do the work first, then ask for the one manual step.

1. If there is no project yet, create one. Name the folder after what they are building:

   ```sh
   git clone --depth 1 https://github.com/jessetinell/extension-starter-for-agents.git <name>
   cd <name> && rm -rf .git && git init
   npm install
   ```

2. Make it theirs: set `name` in `package.json`, and `name` and `description` in
   `src/manifest.json`. Replace `README.md` with a few lines about this extension and delete
   `CHANGELOG.md`; both describe the kit. Leave `starterKit` in `package.json` alone: it
   records the kit version the project was made from.
3. Build what they asked for (see "Adding a feature").
   - "Hello world" with no website named: the `hello` feature on example.com already is
     one. Change its `text` in `feature.json` so the user sees their own words.
   - A named website: scaffold the feature there and delete `src/features/sites/example.com/`.
4. Run `npm run build`. It warns that the browser has not confirmed. That is expected:
   nothing is installed yet.
5. Give the user these steps, with the real absolute path and the page for their feature:

   > 1. Open `chrome://extensions` (`brave://extensions` in Brave, `edge://extensions` in Edge).
   > 2. Turn on **Developer mode** in the top right. Leave it on.
   > 3. Click **Load unpacked** and choose `/absolute/path/to/<name>/build`.
   > 4. Open https://example.com.
   >
   > Tell me when that is done. It is the only manual step; I handle everything after it.

6. When they answer, run `npm run build` again and read the `[reload]` line (see "The loop").
   - `Browser confirmed … mounted`: tell them what they should now see on the page.
   - `Extension confirmed … no eligible target tab`: installed, but the page is not open.
     Ask them to open it, then build again.
   - `has not confirmed`: not installed from this `build/` folder, disabled, or Developer
     mode is off. Help them fix that. Do not go on as if it worked.

After this, never ask the user to reload the extension or a page. `npm run build` does both.

## The loop

After the last edit of a turn, run `npm run build` once. It compiles, tells the running
extension, and prints what the browser did:

- `[reload] Browser confirmed <id> mounted in N tab(s)`: the change is live in the browser.
- `[reload] Extension confirmed <id>; no eligible target tab`: the extension has the build,
  but no open tab is a page a feature runs on.
- `[reload] Build <id> is ready, but the browser has not confirmed it`: the build is on disk
  and nobody acknowledged it. Say so. Do not report the change as live.
- `[reload] Feature mount failed in the browser: …` (exit code 1): a feature threw while
  mounting. Fix it.
- `[build] Failed; keeping the last working build` (exit code 1): compile error. The
  browser still runs the previous build.

Report the acknowledgement, or its absence, as printed. A confirmed mount proves the code
ran, not that it looks right.

- Do not use `npm run dev` for validation. It watches and never exits.
- The build talks to a bridge on localhost. If a sandbox blocks that, run the build with
  the permission it needs.
- A build waits for the focused tab when a feature runs there, otherwise for every open tab
  a feature runs on. `DEV_RELOAD_TABS=1` always waits for all of them.
- `npm run dev:status` prints the build on disk and the browser's last acknowledgement as JSON.
- `npm run check` runs typecheck, the feature check and the tests. Run it before finishing
  a change to runtime, tooling or a module feature.

## Adding a feature

- Scaffold with `npm run feature:new -- <id> <hostname|global> [module|button|style]`.
  Features live in `src/features/sites/<hostname>/<id>/` or `src/features/global/<id>/`.
- Start with a built-in `button` or `style` feature when configuration is enough. Write a
  `module` only for custom behavior.
- `feature.json` is the whole registration. Content scripts, bundles and host permissions
  are generated from it. Never list a feature in the manifest or import site code from a
  shared file.
- Scope hosts with `matches` and SPA routes with `paths`. Use `global` only for a feature
  meant to run on every website.
- Put anything a user might tune in `config`. Config changes apply without reloading the
  extension or the page.

## The feature contract

A module's default export is a mount function receiving `{ id, config, scope, log }`.
Everything it creates must belong to `scope`, because the runtime disposes that scope on
disable, route exit, config change and reload:

- `scope.listen(target, type, listener)` instead of `addEventListener`
- `scope.timeout(callback, ms)` instead of `setTimeout`; there is no interval helper, re-arm a timeout
- `scope.observe(target, options, callback)` or `dom.watch(scope, root, selector, callback)`
  instead of `new MutationObserver`
- `scope.node(element)` for nodes added to the page; `shadowUi(scope, id, css)` for UI
- `scope.signal` for `fetch` and other abortable work; check `scope.disposed` after an `await`
- `scope.own(cleanup)` for anything else

Import these from `@/runtime`. `npm run feature:check` rejects unowned timers, observers
and listeners.

Mounting must be idempotent: a feature can be mounted, disposed and mounted again on the
same page any number of times.

## Where things go

| Change | Place |
| --- | --- |
| Behavior on a website | `src/features/` |
| Work needing extension privileges (cross-origin requests, menus, alarms) | `src/background/index.ts`, reached with `chrome.runtime.sendMessage` |
| A new extension page | `src/pages/<name>/index.html` and `index.ts`; built to `<name>.html` |
| Static files such as icons | `src/public/`, copied to the build root |
| Permissions, name, description | `src/manifest.json` (not `content_scripts`, not feature hosts) |
| Message names and storage keys | `src/shared/protocol.ts` |

`src/runtime/`, `src/background/dev-reload.ts` and `tooling/` are the machinery behind the
loop. Change them only when the task is about the machinery, and run `npm run check` after.

## Tests

Tests run in Node with jsdom; no browser is needed. Put a feature's test next to it as
`feature.test.mjs` (see `src/features/sites/example.com/reading-time/`). A module that
touches the page should have a test that mounts it, changes the page and disposes it.

## Kit version and updates

A project made from this kit is a copy. `starterKit.version` in `package.json` says which
kit version it has; a project without that field was made from 0.1.0. The kit's
[changelog](https://raw.githubusercontent.com/jessetinell/extension-starter-for-agents/main/CHANGELOG.md)
lists every noteworthy change since, newest first, with what each one is for and how to
adopt it. Every version is also a git tag, `v<version>`.

**When to look.** Fetch the changelog when the user asks about updates, before you patch a
bug in kit-owned files (it may already be fixed), and when you start work and the last
look was more than 30 days ago. The last look is `starterKit.checked`, or the day the
project was created when that is missing. After looking, set `starterKit.checked` to
today's date. If you are offline, skip it and carry on.

**What to do with it.** Compare the changelog with the project's version. If there is
nothing newer, say nothing. Otherwise tell the user in a few lines what is new and what
you recommend for this project: fixes are worth taking, features only if the project would
use them, and a `Breaking` entry has a cost you should name. Update only when they say yes.

**How to update.**

1. Get the kit at the target version and at the project's version:
   `git clone --depth 1 --branch v<version> <starterKit.repository> <temp folder>`, once each.
2. For each kit-owned path, compare the project's copy with the kit at the project's
   version. Unchanged: replace it with the new version. Changed by the project: merge by
   hand and keep what the project changed it for.
3. Follow the `Apply` notes of every entry you are adopting. They cover project-owned files.
4. Match `scripts` and `devDependencies` in `package.json` to the kit and set
   `starterKit.version`. Run `npm install`, `npm run check` and `npm run build`.
5. Tell the user which version the project is on now and what changed for them.

| Kit-owned: updates replace these | Project-owned: updates never overwrite these |
| --- | --- |
| `tooling/`, `src/runtime/`, `tests/` | `src/features/`, `src/pages/`, `src/public/` |
| `src/background/dev-reload.ts`, `src/background/feature-settings.ts` | `src/background/index.ts`, `src/manifest.json` |
| `src/shared/protocol.ts`, `src/shared/build.d.ts` | `src/shared/h.ts`, `src/shared/page.css` |
| `tsconfig.json`, `CLAUDE.md`, `.github/workflows/check.yml` | `README.md`, `LICENSE`, the rest of `package.json` |
| `AGENTS.md`, except "Project notes" | "Project notes" in `AGENTS.md` |

Rules that belong to one project go under a `## Project notes` heading at the end of this
file. Updates keep that section and replace everything above it.

## Maintaining the kit

This section applies only in the kit's own repository, where `name` in `package.json` is
`extension-starter-for-agents`. Projects made from the kit ignore it.

Other people's agents decide from `CHANGELOG.md` alone whether an update matters to them,
so it has to be complete and exact. Whenever a change is noteworthy, do all of this in the
same commit:

1. Add an entry at the top of `CHANGELOG.md`, in the format described there.
2. Raise `starterKit.version` in `package.json`. `npm test` fails when it differs from the
   newest changelog entry.
3. After committing, tag it `v<version>` and push the tag.

Noteworthy means a project made from an older version would behave differently, or its
agent should act differently, after adopting the change: anything in kit-owned files that
changes behavior, the feature contract, the `feature.json` format, commands and settings,
what the build writes, and instructions in this file. Typo fixes, wording, refactors with
no change in behavior and edits to the example features are not; they need no entry and no
new version.

Versions follow semver, read from a project's point of view:

- **Patch**: a fix. Kit-owned files can be replaced and nothing else changes.
- **Minor**: something new. Kit-owned files can be replaced; using the new thing is optional.
- **Breaking**: project-owned files must change. Label the entry `Breaking` and write
  `Apply` steps exact enough to follow without reading the diff. This is a major version,
  or a minor one while the kit is below 1.0.
