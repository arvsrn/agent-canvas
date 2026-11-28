/** Fake app screenshots for demo and eval canvases: a desktop window at 2x, with dialogs and toasts. */
import sharp from "sharp"
import { join } from "node:path"

export type Theme = { bg: string; panel: string; text: string; muted: string; line: string; accent: string }
export const LIGHT: Theme = { bg: "#f7f7f8", panel: "#ffffff", text: "#18181b", muted: "#71717a", line: "#e4e4e7", accent: "#2563eb" }
export const DARK: Theme = { bg: "#121214", panel: "#1c1c1f", text: "#fafafa", muted: "#a1a1aa", line: "#2e2e33", accent: "#3b82f6" }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")

/** A fake desktop window at 2x with an optional dialog on top. */
export async function screenshot(dir: string, name: string, t: Theme, opts: { title: string; dialog?: { title: string; body: string[]; danger?: boolean; w?: number; h?: number }; toast?: string; sessions?: number }) {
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
  await sharp(Buffer.from(svg)).withMetadata({ density: 144 }).png().toFile(path)
  return path
}

export async function small(dir: string, name: string, t: Theme, w: number, h: number, title: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}" font-family="Helvetica, Arial, sans-serif">
<rect width="${w}" height="${h}" rx="12" fill="${t.panel}" stroke="${t.line}"/>
<text x="16" y="30" font-size="14" font-weight="600" fill="${t.text}">${esc(title)}</text>
${Array.from({ length: Math.floor((h - 50) / 28) }, (_, i) => `<rect x="16" y="${48 + i * 28}" width="${w - 32 - ((i * 37) % 60)}" height="10" rx="5" fill="${t.line}"/>`).join("")}</svg>`
  const path = join(dir, `${name}.png`)
  await sharp(Buffer.from(svg)).withMetadata({ density: 144 }).png().toFile(path)
  return path
}
