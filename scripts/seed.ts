/**
 * Fills a demo canvas through the real MCP endpoint.
 * Usage: bun scripts/seed.ts [server url]
 */
import sharp from "sharp"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

const SERVER = process.argv[2] ?? "http://localhost:4400"
const dir = join(tmpdir(), "agent-canvas-seed")
mkdirSync(dir, { recursive: true })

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

type Theme = { bg: string; panel: string; text: string; muted: string; line: string; accent: string }
const LIGHT: Theme = { bg: "#f7f7f8", panel: "#ffffff", text: "#18181b", muted: "#71717a", line: "#e4e4e7", accent: "#2563eb" }
const DARK: Theme = { bg: "#121214", panel: "#1c1c1f", text: "#fafafa", muted: "#a1a1aa", line: "#2e2e33", accent: "#3b82f6" }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")

/** A fake desktop window at 2x with an optional dialog on top. */
async function screenshot(name: string, t: Theme, opts: { title: string; dialog?: { title: string; body: string[]; danger?: boolean; w?: number; h?: number }; toast?: string; sessions?: number }) {
  const W = 1440
  const H = 900
  const s = 2
  const rows = Array.from({ length: opts.sessions ?? 8 }, (_, i) => {
    const y = 120 + i * 44
    return `<rect x="16" y="${y}" width="248" height="36" rx="8" fill="${i === 0 ? t.line : "none"}"/>
<text x="32" y="${y + 23}" font-size="13" fill="${t.text}">Session ${i + 1}: ${["Fix login bug", "Refactor store", "Write tests", "Update docs", "Review PR 482", "Audit dialogs", "Ship release", "Clean up CSS"][i % 8]}</text>`
  }).join("")
  const lines = Array.from({ length: 9 }, (_, i) => `<rect x="320" y="${140 + i * 34}" width="${520 + ((i * 97) % 400)}" height="12" rx="6" fill="${t.line}"/>`).join("")
  let dialog = ""
  if (opts.dialog) {
    const dw = opts.dialog.w ?? 480
    const dh = opts.dialog.h ?? 220
    const dx = (W - dw) / 2
    const dy = (H - dh) / 2 - 40
    const body = opts.dialog.body.map((l, i) => `<text x="${dx + 24}" y="${dy + 92 + i * 22}" font-size="14" fill="${t.muted}">${esc(l)}</text>`).join("")
    dialog = `<rect width="${W}" height="${H}" fill="#000" opacity=".35"/>
<rect x="${dx}" y="${dy}" width="${dw}" height="${dh}" rx="14" fill="${t.panel}" stroke="${t.line}"/>
<text x="${dx + 24}" y="${dy + 52}" font-size="18" font-weight="600" fill="${t.text}">${esc(opts.dialog.title)}</text>${body}
<rect x="${dx + dw - 224}" y="${dy + dh - 60}" width="96" height="36" rx="8" fill="none" stroke="${t.line}"/>
<text x="${dx + dw - 176}" y="${dy + dh - 37}" font-size="14" fill="${t.text}" text-anchor="middle">Cancel</text>
<rect x="${dx + dw - 116}" y="${dy + dh - 60}" width="92" height="36" rx="8" fill="${opts.dialog.danger ? "#dc2626" : t.accent}"/>
<text x="${dx + dw - 70}" y="${dy + dh - 37}" font-size="14" fill="#fff" text-anchor="middle">${opts.dialog.danger ? "Delete" : "Save"}</text>`
  }
  const toast = opts.toast
    ? `<rect x="${W - 340}" y="${H - 84}" width="316" height="56" rx="12" fill="${t.text}"/><text x="${W - 316}" y="${H - 50}" font-size="14" fill="${t.bg}">${esc(opts.toast)}</text>`
    : ""
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * s}" height="${H * s}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<rect width="280" height="${H}" fill="${t.panel}"/><line x1="280" y1="0" x2="280" y2="${H}" stroke="${t.line}"/>
<circle cx="24" cy="24" r="6" fill="#ff5f57"/><circle cx="44" cy="24" r="6" fill="#febc2e"/><circle cx="64" cy="24" r="6" fill="#28c840"/>
<text x="24" y="86" font-size="12" font-weight="600" fill="${t.muted}">SESSIONS</text>${rows}
<text x="320" y="96" font-size="22" font-weight="600" fill="${t.text}">${esc(opts.title)}</text>${lines}
<rect x="320" y="${H - 120}" width="${W - 360}" height="88" rx="14" fill="${t.panel}" stroke="${t.line}"/>
<text x="344" y="${H - 70}" font-size="15" fill="${t.muted}">Ask anything…</text>
${dialog}${toast}</svg>`
  const path = join(dir, `${name}.png`)
  await sharp(Buffer.from(svg)).png().toFile(path)
  return path
}

async function small(name: string, t: Theme, w: number, h: number, title: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}" font-family="Helvetica, Arial, sans-serif">
<rect width="${w}" height="${h}" rx="12" fill="${t.panel}" stroke="${t.line}"/>
<text x="16" y="30" font-size="14" font-weight="600" fill="${t.text}">${esc(title)}</text>
${Array.from({ length: Math.floor((h - 50) / 28) }, (_, i) => `<rect x="16" y="${48 + i * 28}" width="${w - 32 - ((i * 37) % 60)}" height="10" rx="5" fill="${t.line}"/>`).join("")}</svg>`
  const path = join(dir, `${name}.png`)
  await sharp(Buffer.from(svg)).png().toFile(path)
  return path
}

const files = await call("list_files", {})
if (files.includes("desktop-audit ")) {
  console.log("desktop-audit already exists, skipping")
  process.exit(0)
}

await call("create_file", { id: "desktop-audit", name: "Desktop app audit" })
await call("upsert_section", { file: "desktop-audit", id: "dialogs-light", title: "Dialogs, light mode", columns: 3, cellWidth: 720, gap: 64 })
await call("upsert_section", { file: "desktop-audit", id: "dialogs-dark", title: "Dialogs, dark mode", columns: 3, cellWidth: 720, gap: 64, place: { to: "dialogs-light", side: "right", gap: 240 } })
await call("upsert_section", { file: "desktop-audit", id: "toasts", title: "Toasts and small popovers", columns: 6, cellWidth: 360, gap: 48, place: { to: "dialogs-light", side: "below", gap: 240 } })
await call("upsert_section", { file: "desktop-audit", id: "empty-states", title: "Empty states", columns: 2, cellWidth: 720, place: { to: "toasts", side: "right", gap: 240 } })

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
      scale: 2,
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
    scale: 2,
  })
}
await call("add_images", { file: "desktop-audit", section: "toasts", images: toasts })

await call("add_images", {
  file: "desktop-audit",
  section: "empty-states",
  images: [
    { id: "empty-no-sessions", path: await screenshot("empty-1", LIGHT, { title: "No sessions yet", sessions: 0 }), title: "Main window, no sessions yet, light mode", scale: 2 },
    { id: "empty-no-sessions-dark", path: await screenshot("empty-2", DARK, { title: "No sessions yet", sessions: 0 }), title: "Main window, no sessions yet, dark mode", scale: 2 },
  ],
})

await call("add_images", {
  file: "desktop-audit",
  images: [
    {
      id: "loose-error-toast",
      path: await screenshot("loose", LIGHT, { title: "Fix login bug", toast: "Couldn't reach the server" }),
      title: "Main window with connection error toast (not sorted yet)",
      scale: 2,
      x: -1800,
      y: 0,
    },
  ],
})

await call("create_file", { id: "generated-icons", name: "Generated app icons" })
await call("upsert_section", { file: "generated-icons", id: "round-1", title: "Round 1, gradient squircles", columns: 4, cellWidth: 256 })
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
