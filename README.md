# agent-canvas

A shared canvas where agents put images and people leave comments on them.

- Agents use the MCP server to make files and sections, add images and read comments.
- People pan and zoom the canvas, then click (point) or drag (area) on an image to comment.
- The canvas is the source of truth. Any agent session can read what's open and mark comments as addressed.

## Run

```sh
bun install
bun run dev          # API + MCP on :4400, web app on :4401
bun scripts/seed.ts  # optional demo canvases
```

Open http://localhost:4401.

Production: `bun run build && AGENT_CANVAS_PUBLIC_URL=https://… bun run start` serves the web app and API from one port (`PORT`, default 4400). Data lives in `./data` (`AGENT_CANVAS_DATA` to change).

## Connect an agent

MCP endpoint: `http://localhost:4400/mcp` (streamable HTTP, no auth).

OpenCode (`~/.config/opencode/opencode.json`):

```json
{ "mcp": { "agent-canvas": { "type": "remote", "url": "http://localhost:4400/mcp" } } }
```

The agent guide is in `skill/agent-canvas/SKILL.md`. Short instructions are also sent by the MCP server itself.

Images can also be uploaded without MCP:

```sh
curl -F image=@shot.png -F title="Settings dialog, dark mode" -F section=dialogs -F scale=2 \
  http://localhost:4400/api/files/desktop-audit/images
```

## How it's built

- `shared/layout.ts`: section grid layout and relative section placement, used by server and client.
- `server/`: Bun, SQLite (`bun:sqlite`), sharp. Images are stored by content hash with 256px and 1024px versions.
  - `mcp.ts`: tools and instructions. Every call is logged to the `mcp_log` table for reviewing how agents use it.
  - `render.ts`: server-side rendering for `view`, `get_image` and `view_comments`.
  - `index.ts`: HTTP, assets, and the per-file WebSocket (changes, presence, cursors).
- `web/`: Svelte 5. Three layers:
  - WebGPU (`canvas/renderer.ts`): sections, images, pixel grid at 800%+. Images use nearest sampling when magnified and mipmaps when minified. Each image loads at the resolution its on-screen size needs. Off-screen images aren't drawn, and GPU memory is capped with least-recently-used eviction.
  - Canvas 2D (`canvas/labels.ts`): section chips and image titles at a fixed screen size.
  - DOM: comments, clusters, cursors, menus.

Reviewing agent behaviour:

```sh
sqlite3 data/agent-canvas.sqlite "select datetime(ts/1000,'unixepoch'), tool, ok, args from mcp_log order by id desc limit 50"
```

## License

MIT
