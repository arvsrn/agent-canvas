# agent-canvas

A shared canvas where agents put images and people leave comments on them.

- Agents use the MCP server to make files and sections, add images and read comments.
- People pan and zoom the canvas, then click (point) or drag (area) on an image to comment.
- The canvas is the source of truth. Any agent session can read what's open and mark comments as addressed.

## Install

Needs [Bun](https://bun.sh) (1.3 or later) and macOS or Linux.

```sh
git clone https://github.com/arvsrn/agent-canvas.git
cd agent-canvas
bun run setup
```

That's it. Then ask your agent to "put these screenshots on agent-canvas", or open http://localhost:4747.

`setup` is safe to run again. It:

1. installs dependencies and builds the web app,
2. adds an `agent-canvas` command (in `~/.bun/bin`),
3. runs the server in the background on port 4747: a LaunchAgent on macOS (`~/Library/LaunchAgents/dev.agent-canvas.plist`) or a systemd user service on Linux, so it starts at login and restarts if it crashes,
4. connects OpenCode: adds the MCP server to `~/.config/opencode/opencode.json` and links the agent skill into `~/.config/opencode/skills` (and `~/.claude/skills` if you use Claude Code).

Canvases are stored in `~/.agent-canvas/data`. The server idles at about 40 MB and no CPU.

### Other agents

The MCP server is streamable HTTP at `http://localhost:4747/mcp`, no auth.

| Client | Setup |
|---|---|
| OpenCode | done by `setup` |
| Claude Code | `claude mcp add --transport http agent-canvas http://localhost:4747/mcp` |
| Cursor | `{ "mcpServers": { "agent-canvas": { "url": "http://localhost:4747/mcp" } } }` in `~/.cursor/mcp.json` |

The MCP server sends short usage instructions on connect. The full agent guide is `skill/agent-canvas/SKILL.md`.

### The `agent-canvas` command

```
agent-canvas status            is it running, where's the data, which port
agent-canvas start | stop | restart
agent-canvas open [file]       open the canvas (or one file) in the browser
agent-canvas logs [-f]         server log
agent-canvas update            after git pull: install, rebuild, restart
agent-canvas tools             list the MCP tools
agent-canvas call <tool> [json]  use a tool from the shell, e.g. agent-canvas call list_files
agent-canvas uninstall         remove the background service (keeps your canvases)
```

`AGENT_CANVAS_PORT` and `AGENT_CANVAS_HOME` (default `~/.agent-canvas`) change the port and data folder; run `setup` again after changing them.

To remove everything: `agent-canvas uninstall`, then delete `~/.agent-canvas`, the `agent-canvas` entry in your OpenCode config and the `agent-canvas` skill links.

Images can also be uploaded without MCP:

```sh
curl -F image=@shot.png -F title="Settings dialog, dark mode" -F section=dialogs -F scale=2 \
  http://localhost:4747/api/files/desktop-audit/images
```

## Develop

```sh
bun install
bun run dev          # API + MCP on :4400, web app on :4401, with reload
bun scripts/seed.ts  # optional demo canvases
```

Open http://localhost:4401. The dev server uses `./data` in the repo, so experiments don't touch the canvases in `~/.agent-canvas`. Run it against those instead with `AGENT_CANVAS_DATA=~/.agent-canvas/data bun run dev`. After changing the server or web app, `agent-canvas update` puts the change into the background service.

Tests: `bun test`. Typecheck: `bun run typecheck`. Testing the MCP with real agents: see `eval/README.md`.

## How it's built

- `shared/layout.ts`: section grid layout and relative section placement, used by server and client.
- `server/`: Bun, SQLite (`bun:sqlite`), sharp. Images are stored by content hash with 256px and 1024px versions, plus 32, 128 and 512px squares (the image stretched to fill) that the client packs into texture atlases. `/thumbs/<size>?h=<hash>,…` returns many squares in one response.
  - `mcp.ts`: tools and instructions. Every call is logged to the `mcp_log` table for reviewing how agents use it.
  - `render.ts`: server-side rendering for `view`, `get_image` and `view_comments`.
  - `index.ts`: HTTP, assets, and the per-file WebSocket (changes, presence, cursors).
- `web/`: Svelte 5. Three layers:
  - Scene (`canvas/scene.ts`): the layout packed into flat arrays with a uniform grid over the images, rebuilt only when the document changes. Culling and hit testing cost what's on screen, not what's in the file.
  - WebGPU (`canvas/renderer.ts`): sections, images, pixel grid at 800%+. Images up to 640 device pixels draw from atlas pages of square thumbnails (32, 128 or 512px slots by on-screen size), one instanced draw call per page. Bigger ones get their own texture at the server tier they need, with nearest sampling when magnified. Loads go nearest-to-centre first, and atlas slots and textures are evicted least recently drawn first.
  - Canvas 2D (`canvas/labels.ts`): section chips and image titles at a fixed screen size.
  - DOM: comments, clusters, cursors, menus. Pins sit at world positions and are placed in CSS from `--cx`, `--cy` and `--s` on the canvas, so panning doesn't rerender them. Only pins near the viewport are in the DOM.

Performance: press Shift+P (or add `?perf` to the URL) for frame times, draw calls and texture memory. `bun scripts/bulk.ts 30000` fills a file with 30,000 images from existing assets, and `scripts/bench.browser.js` drives a fixed pan and zoom path in the page and reports per-frame main-thread time.

Resource limits: image work (uploads, thumbnails, `view` renders) runs at most two jobs at a time with two threads each, and the image cache is off, so a burst queues up instead of taking every core. The MCP call log keeps the latest 5,000 calls.

Reviewing agent behaviour:

```sh
sqlite3 ~/.agent-canvas/data/agent-canvas.sqlite "select datetime(ts/1000,'unixepoch'), tool, ok, args from mcp_log order by id desc limit 50"
```

## License

MIT
