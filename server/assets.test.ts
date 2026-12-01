import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import sharp from "sharp"
import { assetPath, gcAssets, getAsset, ingest, SQUARES, squarePath, TIERS } from "./assets"
import * as store from "./store"

async function makePng(r: number, g: number, b: number, w = 400, h = 300) {
  return new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer())
}

describe("asset garbage collection", () => {
  test("removes unreferenced assets and their derived files while keeping referenced and archived ones", async () => {
    const keepAsset = await ingest(await makePng(10, 20, 30, 400, 300))
    const archivedAsset = await ingest(await makePng(40, 50, 60, 400, 300))
    const orphanAsset = await ingest(await makePng(70, 80, 90, 400, 300))

    store.createFile({ id: "gc-active", name: "Active" })
    store.upsertSection("gc-active", { id: "s", title: "S" })
    store.addImages("gc-active", [{ id: "keep", title: "Keep", asset: keepAsset }], { section: "s" })

    store.createFile({ id: "gc-archived", name: "Archived" })
    store.upsertSection("gc-archived", { id: "s", title: "S" })
    store.addImages("gc-archived", [{ id: "arch", title: "Arch", asset: archivedAsset }], { section: "s" })
    store.archiveFile("gc-archived", true)

    // Default 7-day grace period skips fresh orphans.
    const skipped = gcAssets()
    expect(getAsset(orphanAsset.hash)).not.toBeNull()
    expect(skipped.assets).toBe(0)

    // Dry run reports without deleting.
    const dry = gcAssets({ minAgeMs: 0, dryRun: true })
    expect(dry.assets).toBeGreaterThanOrEqual(1)
    expect(dry.files).toBeGreaterThanOrEqual(1)
    expect(dry.bytes).toBeGreaterThan(0)
    expect(getAsset(orphanAsset.hash)).not.toBeNull()
    expect(existsSync(assetPath(orphanAsset.hash, "full"))).toBe(true)

    // Real sweep deletes orphan + all its tiers and squares, but keeps active and archived assets.
    const swept = gcAssets({ minAgeMs: 0 })
    expect(swept.assets).toBeGreaterThanOrEqual(1)
    expect(getAsset(orphanAsset.hash)).toBeNull()
    expect(existsSync(assetPath(orphanAsset.hash, "full"))).toBe(false)
    for (const tier of TIERS) expect(existsSync(assetPath(orphanAsset.hash, tier))).toBe(false)
    for (const sq of SQUARES) expect(existsSync(squarePath(orphanAsset.hash, sq))).toBe(false)

    expect(getAsset(keepAsset.hash)).not.toBeNull()
    expect(existsSync(assetPath(keepAsset.hash, "full"))).toBe(true)
    expect(getAsset(archivedAsset.hash)).not.toBeNull()
    expect(existsSync(assetPath(archivedAsset.hash, "full"))).toBe(true)
  })
})
