/**
 * Fills a file with many images reusing assets already in the store, for render benchmarks.
 * Usage: bun scripts/bulk.ts [count] [file id]
 */
import { db } from "../server/db"
import * as store from "../server/store"
import type { Asset } from "../server/assets"

const COUNT = Number(process.argv[2] ?? 30000)
const FILE = process.argv[3] ?? `bulk-${COUNT}`
const SECTIONS = 16

const assets = db.query("select hash, width, height, mime, scale from assets").all() as Asset[]
if (!assets.length) throw new Error("No assets yet. Run scripts/stress.ts first.")

if (store.getFile(FILE)) store.deleteFile(FILE)
store.createFile({ id: FILE, name: `Bulk, ${COUNT} images` })
for (let s = 0; s < SECTIONS; s++) {
  store.upsertSection(FILE, {
    id: `s${s}`,
    title: `Batch ${s + 1}`,
    columns: 24,
    ...(s === 0 ? { x: 0, y: 0 } : { place: { to: `s${s - (s % 4 ? 1 : 4)}`, side: s % 4 ? "right" : "below", gap: 400 } }),
  } as any)
}
const per = Math.ceil(COUNT / SECTIONS)
for (let s = 0; s < SECTIONS; s++) {
  const inputs = []
  for (let i = s * per; i < Math.min(COUNT, (s + 1) * per); i++) {
    const asset = assets[i % assets.length]!
    inputs.push({ id: `img-${i}`, title: `Bulk image ${i}, ${asset.width}×${asset.height}`, asset, scale: 2 })
  }
  store.addImages(FILE, inputs, { section: `s${s}` })
  console.log(`section ${s + 1}/${SECTIONS}`)
}
console.log("done", FILE)
