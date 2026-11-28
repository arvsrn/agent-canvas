/**
 * Makes the generated inputs the cases use: fake app screenshots (light and dark dialogs, toasts,
 * empty states) and the "messy" folder (a huge poster, one retina screenshot with and without DPI,
 * a JPEG claiming 300 DPI, 40 avatars). Run once; everything goes to eval/.out.
 * Usage: bun eval/prepare.ts
 */
import sharp from "sharp"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DARK, LIGHT, screenshot, small } from "../scripts/mock-ui"
import { MESSY, UI } from "./lib"

mkdirSync(UI, { recursive: true })
mkdirSync(join(MESSY, "many"), { recursive: true })

const dialogs: Record<string, { title: string; body: string[]; danger?: boolean; w?: number; h?: number }> = {
  "delete-session": { title: "Delete this session?", body: ["This removes the session and its history.", "You can't undo this."], danger: true },
  "rename-session": { title: "Rename session", body: ["Session title", "Fix login bug"] },
  "settings-general": { title: "Settings", body: ["Theme: System", "Font size: 13", "Send with Enter: On", "Show line numbers: Off", "Telemetry: Off"], w: 760, h: 520 },
  "settings-providers": { title: "Providers", body: ["No providers connected yet.", "Connect Anthropic, OpenAI or a local model."], w: 760, h: 420 },
  "model-picker": { title: "Choose a model", body: ["Claude Opus 5", "Claude Sonnet 5", "GPT-6", "Gemini 3 Pro", "Local: llama"], w: 560, h: 380 },
  "share-session": { title: "Share session", body: ["Anyone with the link can view this session."] },
}
for (const [theme, t] of [["light", LIGHT], ["dark", DARK]] as const) {
  for (const [id, dialog] of Object.entries(dialogs)) await screenshot(UI, `${id}-${theme}`, t, { title: "Fix login bug", dialog })
  await screenshot(UI, `empty-${theme}`, t, { title: "No sessions yet", sessions: 0 })
}
await screenshot(UI, "connection-error-light", LIGHT, { title: "Fix login bug", toast: "Couldn't reach the server" })
const toasts = ["Link copied", "Session deleted", "Couldn't reach the server", "Update ready, restart to install", "Saved", "Model switched to Sonnet"]
for (const [i, label] of toasts.entries()) await small(UI, `toast-${i}`, i % 2 ? DARK : LIGHT, 320, 72 + (i % 3) * 40, label)

const svg = (w: number, h: number, label: string, hue = 200) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g"><stop offset="0" stop-color="hsl(${hue},70%,60%)"/><stop offset="1" stop-color="hsl(${hue + 60},70%,40%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><text x="${w / 2}" y="${h / 2}" font-size="${Math.round(h / 8)}" text-anchor="middle" fill="#fff" font-family="Helvetica">${label}</text></svg>`)
await sharp(svg(12000, 9000, "Site map poster")).png().toFile(join(MESSY, "sitemap-poster.png"))
await sharp(join(UI, "settings-general-light.png")).withMetadata({ density: 72 }).png().toFile(join(MESSY, "settings-nodpi.png"))
await sharp(join(UI, "settings-general-light.png")).withMetadata({ density: 144 }).png().toFile(join(MESSY, "settings-dpi.png"))
await sharp(svg(1600, 1200, "Whiteboard photo", 30)).jpeg().withMetadata({ density: 300 }).toFile(join(MESSY, "whiteboard.jpg"))
for (let i = 1; i <= 40; i++) await sharp(svg(240, 240, "#" + i, i * 9)).png().toFile(join(MESSY, "many", `avatar-${String(i).padStart(2, "0")}.png`))
console.log(`Wrote ${UI} and ${MESSY}`)
