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

2. Set `name` in `package.json`, and `name` and `description` in `src/manifest.json`.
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
