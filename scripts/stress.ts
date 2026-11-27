/**
 * Uploads many distinct images to a "stress" file to test rendering performance.
 * Usage: bun scripts/stress.ts [count] [server url]
 */
import sharp from "sharp"

const COUNT = Number(process.argv[2] ?? 800)
const SERVER = process.argv[3] ?? "http://localhost:4400"

async function call(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${SERVER}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  })
  return ((await res.json()) as any).result
}

await call("create_file", { id: "stress", name: `Stress test, ${COUNT} images` })
const SECTIONS = 8
for (let s = 0; s < SECTIONS; s++) {
  await call("upsert_section", {
    file: "stress",
    id: `s${s}`,
    title: `Batch ${s + 1}`,
    columns: 10,
    cellWidth: 400,
    ...(s === 0 ? { x: 0, y: 0 } : { place: { to: `s${s - 1}`, side: s % 2 ? "right" : "below", gap: 300 } }),
  })
}

let done = 0
const queue = Array.from({ length: COUNT }, (_, i) => i)
async function worker() {
  for (;;) {
    const i = queue.shift()
    if (i === undefined) return
    const w = 800 + ((i * 131) % 1200)
    const h = 500 + ((i * 71) % 900)
    const hue = (i * 37) % 360
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue},60%,55%)"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 3}" fill="hsl(${(hue + 180) % 360},70%,60%)"/><text x="40" y="120" font-size="96" font-family="Helvetica" fill="#fff">#${i}</text></svg>`
    const png = await sharp(Buffer.from(svg)).png().toBuffer()
    const form = new FormData()
    form.set("image", new Blob([png], { type: "image/png" }))
    form.set("id", `img-${i}`)
    form.set("title", `Stress image ${i}, ${w}×${h}`)
    form.set("section", `s${i % SECTIONS}`)
    form.set("scale", "2")
    const res = await fetch(`${SERVER}/api/files/stress/images`, { method: "POST", body: form })
    if (!res.ok) console.error(i, await res.text())
    if (++done % 100 === 0) console.log(done)
  }
}
await Promise.all(Array.from({ length: 8 }, worker))
console.log("done", done)
