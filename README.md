# Browser Extension Starter Kit for Coding Agents

Build a browser extension by talking to your coding agent. You install the extension
once. After that the agent edits, builds, and is told by the browser itself whether the
change is live:

```text
$ npm run build
[build] Extension 3cb6b83469e146e5: 3 features, 1 content bundles, 2 pages in 33ms
[reload] Browser confirmed 3cb6b83469e146e5 mounted in 1 tab(s), 110ms
```

- For extensions that add features to websites: buttons, restyling, automation, scoped per site.
- Works with Claude Code, Codex, Cursor and any other agent that can run commands.
- Chrome, Brave, Edge and Arc. Manifest V3. Needs Node.js 22.13 or later.
- The extension contains no AI. The kit is built so that an agent can develop it.

## Start

Say this to your agent:

> Build me a hello world extension based on https://github.com/jessetinell/extension-starter-for-agents

The agent sets up the project, then asks you for the one manual step:

1. Open `chrome://extensions` and turn on **Developer mode**. Leave it on.
2. Click **Load unpacked** and choose the project's `build/` folder.

From then on you describe what you want and the agent puts it in your browser. You never
reload the extension or the page yourself.

### For agents

```sh
git clone --depth 1 https://github.com/jessetinell/extension-starter-for-agents.git my-extension
cd my-extension && rm -rf .git && git init
npm install
```

Then read [`AGENTS.md`](AGENTS.md) and follow "First run". It has the steps to give the
user and the rules for changing the code.

## What a build does

| You changed | In the browser |
| --- | --- |
| Settings in a `feature.json` | Running features update in place, in milliseconds |
| Code | The extension reloads itself and re-injects into open tabs. Pages keep their state |
| Something that does not compile | Nothing. The previous build keeps running and the command fails |

The command then waits a few seconds and prints what the browser reported: mounted,
running with no matching tab open, a feature that threw, or no answer at all. No answer
is a warning, never a success.

## Features are folders

One `feature.json` registers a feature. Content scripts, bundles and host permissions are
generated from it.

```json
{
  "id": "hello",
  "matches": ["https://*.example.com/*"],
  "kind": "button",
  "config": { "text": "Hello from your extension", "color": "#4f46e5" }
}
```

- `button` and `style` features need no code. A `module` feature points at a `feature.ts`.
- `paths` narrows a feature to routes and follows single-page navigation.
- Each site loads only the code written for it.
- Every listener, timer, observer and node a feature creates belongs to a scope that is
  disposed when the feature is switched off, the route changes or the extension reloads.
  `npm run feature:check` rejects code that bypasses it.

The three features in `src/features/sites/example.com/` show each kind. The full contract
is in [`AGENTS.md`](AGENTS.md).

## Commands

```sh
npm run build         # Build once, update the browser, report what it said
npm run dev           # Same, then rebuild whenever src/ changes
npm run dev:status    # The build on disk and the browser's last report, as JSON
npm run feature:new   # Scaffold a feature: -- <id> <hostname|global> [module|button|style]
npm run check         # Typecheck, feature check and tests (Node and jsdom, no browser)
npm run release       # Production build in dist/ and a zip in zip/
```

| Variable | Effect |
| --- | --- |
| `REQUIRE_RELOAD=1` | Fail the build when the browser does not answer |
| `SKIP_RELOAD=1` | Build without the reload listener and without notifying the browser |
| `DEV_RELOAD_TABS=1` | Wait for every open tab a feature runs on, not only the focused one. `0` leaves tabs alone |
| `RELOAD_PORT` | Port of the localhost bridge. By default derived from the project path, so projects do not collide |

Release builds contain no reload listener, no localhost permission and no source maps.

## Updates

A project made from the kit is a copy, so it updates by choice. The kit is versioned, and
[`CHANGELOG.md`](CHANGELOG.md) lists every noteworthy change with how to adopt it. Ask your
agent "is there a kit update worth taking?" and it compares your version with the log;
`AGENTS.md` tells it how.

## License

MIT
