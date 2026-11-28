/**
 * Fills a demo canvas through the real MCP endpoint.
 * Usage: bun scripts/seed.ts [server url]
 */
import sharp from "sharp"
import { DARK, LIGHT, screenshot as shot, small as smallShot } from "./mock-ui"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

const SERVER = process.argv[2] ?? "http://localhost:4400"
const dir = join(tmpdir(), "agent-canvas-seed")
mkdirSync(dir, { recursive: true })
const screenshot = (...args: Parameters<typeof shot> extends [string, ...infer R] ? R : never) => shot(dir, ...args)
const small = (...args: Parameters<typeof smallShot> extends [string, ...infer R] ? R : never) => smallShot(dir, ...args)

let rpcId = 0
async function call(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${SERVER}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  })
  const json = (await res.json()) as any
  if (json.error) throw new Error(JSON.stringify(json.error))
  const text = json.result.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")
  if (json.result.isError) throw new Error(`${name}: ${text}`)
  return text
}

const files = await call("list_files", {})
if (files.includes("desktop-audit ")) {
  console.log("desktop-audit already exists, skipping")
  process.exit(0)
}

await call("create_file", { id: "desktop-audit", name: "Desktop app audit" })
await call("upsert_section", { file: "desktop-audit", id: "dialogs-light", title: "Dialogs, light mode", columns: 3, gap: 64 })
await call("upsert_section", { file: "desktop-audit", id: "dialogs-dark", title: "Dialogs, dark mode", columns: 3, gap: 64, place: { to: "dialogs-light", side: "right", gap: 240 } })
await call("upsert_section", { file: "desktop-audit", id: "toasts", title: "Toasts and small popovers", columns: 6, gap: 48, place: { to: "dialogs-light", side: "below", gap: 240 } })
await call("upsert_section", { file: "desktop-audit", id: "empty-states", title: "Empty states", columns: 2, place: { to: "toasts", side: "right", gap: 240 } })

const dialogs = [
  { id: "delete-session", title: "Delete session confirmation", dialog: { title: "Delete this session?", body: ["This removes the session and its history.", "You can't undo this."], danger: true } },
  { id: "rename-session", title: "Rename session dialog, title field focused", dialog: { title: "Rename session", body: ["Session title", "Fix login bug"] } },
  { id: "settings-general", title: "Settings dialog, General tab", dialog: { title: "Settings", body: ["Theme: System", "Font size: 13", "Send with Enter: On", "Show line numbers: Off", "Telemetry: Off"], w: 760, h: 520 } },
  { id: "settings-providers", title: "Settings dialog, Providers tab, no API keys added", dialog: { title: "Providers", body: ["No providers connected yet.", "Connect Anthropic, OpenAI or a local model."], w: 760, h: 420 } },
  { id: "model-picker", title: "Model picker, search empty", dialog: { title: "Choose a model", body: ["Claude Opus 5", "Claude Sonnet 5", "GPT-6", "Gemini 3 Pro", "Local: llama"], w: 560, h: 380 } },
  { id: "share-session", title: "Share session dialog, link not created yet", dialog: { title: "Share session", body: ["Anyone with the link can view this session."] } },
]

for (const [theme, t, section] of [["light", LIGHT, "dialogs-light"], ["dark", DARK, "dialogs-dark"]] as const) {
  const images = []
  for (const d of dialogs) {
    images.push({
      id: `${d.id}-${theme}`,
      path: await screenshot(`${d.id}-${theme}`, t, { title: "Fix login bug", dialog: d.dialog }),
      title: `${d.title}, ${theme} mode`,
      tags: ["dialog", theme],
      source: "desktop app, macOS, 1440×900 window",
    })
  }
  await call("add_images", { file: "desktop-audit", section, images })
}

const toasts = []
for (const [i, label] of ["Link copied", "Session deleted", "Couldn't reach the server", "Update ready, restart to install", "Saved", "Model switched to Sonnet"].entries()) {
  const t = i % 2 ? DARK : LIGHT
  toasts.push({
    id: `toast-${label.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "")}`,
    path: await small(`toast-${i}`, t, 320, 72 + (i % 3) * 40, label),
    title: `Toast: "${label}", ${i % 2 ? "dark" : "light"} mode`,
    tags: ["toast"],
  })
}
await call("add_images", { file: "desktop-audit", section: "toasts", images: toasts })

await call("add_images", {
  file: "desktop-audit",
  section: "empty-states",
  images: [
    { id: "empty-no-sessions", path: await screenshot("empty-1", LIGHT, { title: "No sessions yet", sessions: 0 }), title: "Main window, no sessions yet, light mode" },
    { id: "empty-no-sessions-dark", path: await screenshot("empty-2", DARK, { title: "No sessions yet", sessions: 0 }), title: "Main window, no sessions yet, dark mode" },
  ],
})

await call("add_images", {
  file: "desktop-audit",
  images: [
    {
      id: "loose-error-toast",
      path: await screenshot("loose", LIGHT, { title: "Fix login bug", toast: "Couldn't reach the server" }),
      title: "Main window with connection error toast (not sorted yet)",
      x: -1800,
      y: 0,
    },
  ],
})

await call("create_file", { id: "generated-icons", name: "Generated app icons" })
await call("upsert_section", { file: "generated-icons", id: "round-1", title: "Round 1, gradient squircles", columns: 4 })
const icons = []
for (let i = 0; i < 8; i++) {
  const hue = i * 45
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},80%,62%)"/><stop offset="1" stop-color="hsl(${hue + 50},80%,45%)"/></linearGradient></defs><rect x="32" y="32" width="448" height="448" rx="110" fill="url(#g)"/><circle cx="256" cy="256" r="${80 + i * 8}" fill="none" stroke="#fff" stroke-width="28" opacity=".9"/></svg>`
  const path = join(dir, `icon-${i}.png`)
  await sharp(Buffer.from(svg)).png().toFile(path)
  icons.push({ id: `icon-r1-${i + 1}`, path, title: `Icon option ${i + 1}, ring on hue ${hue}° gradient`, tags: ["icon", "round-1"], source: "generated, prompt: minimal ring app icon" })
}
await call("add_images", { file: "generated-icons", section: "round-1", images: icons })

console.log(await call("overview", { file: "desktop-audit" }))
