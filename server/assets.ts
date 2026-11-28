import sharp, { type Metadata } from "sharp"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { ASSET_DIR, db } from "./db"

export const TIERS = [256, 1024] as const
/** Square thumbnails for the client's texture atlases: the image stretched to fill a size×size square. */
export const SQUARES = [32, 128, 512] as const
export type Square = (typeof SQUARES)[number]
export type Tier = (typeof TIERS)[number] | "full"

export type Asset = { hash: string; width: number; height: number; mime: string; scale: number }

const MIME: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
}

export function assetPath(hash: string, tier: Tier): string {
  return tier === "full" ? join(ASSET_DIR, hash) : join(ASSET_DIR, `${hash}-${tier}.webp`)
}

export function getAsset(hash: string): Asset | null {
  return (db.query("select hash, width, height, mime, scale from assets where hash = ?").get(hash) as Asset | null) ?? null
}

/** Stores an image by content hash with a 256px and 1024px version for zoomed-out views. */
export async function ingest(bytes: Uint8Array): Promise<Asset> {
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 32)
  const existing = getAsset(hash)
  if (existing) return existing

  const meta = await sharp(bytes).metadata()
  let data = bytes
  let format = meta.format ?? ""
  if (!MIME[format] || format === "gif") {
    data = new Uint8Array(await sharp(bytes).png().toBuffer())
    format = "png"
  }
  if (!meta.width || !meta.height) throw new Error("Could not read the image size")

  await Bun.write(assetPath(hash, "full"), data)
  for (const tier of TIERS) {
    if (meta.width <= tier) continue
    await sharp(data).resize({ width: tier }).webp({ quality: 88 }).toFile(assetPath(hash, tier))
  }
  const asset = { hash, width: meta.width, height: meta.height, mime: MIME[format]!, scale: densityScale(meta) }
  db.query("insert into assets (hash, width, height, mime, scale, bytes, created_at) values (?, ?, ?, ?, ?, ?, ?)").run(
    hash,
    asset.width,
    asset.height,
    asset.mime,
    asset.scale,
    data.byteLength,
    Date.now(),
  )
  await Promise.all(SQUARES.map((size) => square(asset, size)))
  return asset
}

export function squarePath(hash: string, size: Square): string {
  return join(ASSET_DIR, `${hash}-sq${size}.webp`)
}

const squares = new Map<string, Promise<Uint8Array | null>>()

/** The square thumbnail's bytes, made on first use from the smallest stored version that covers it. */
export function square(asset: Asset, size: Square): Promise<Uint8Array | null> {
  const key = `${asset.hash}-${size}`
  const pending = squares.get(key)
  if (pending) return pending
  const job = (async () => {
    const path = squarePath(asset.hash, size)
    const file = Bun.file(path)
    if (await file.exists()) return new Uint8Array(await file.arrayBuffer())
    let source = assetPath(asset.hash, "full")
    for (const tier of TIERS) {
      const h = Math.floor((asset.height * tier) / asset.width)
      if (asset.width > tier && tier >= size && h >= size && existsSync(assetPath(asset.hash, tier))) {
        source = assetPath(asset.hash, tier)
        break
      }
    }
    if (!existsSync(source)) return null
    const out = await sharp(source).resize({ width: size, height: size, fit: "fill" }).webp({ quality: 85 }).toBuffer()
    await Bun.write(path, out)
    return new Uint8Array(out)
  })().finally(() => squares.delete(key))
  squares.set(key, job)
  return job
}

/**
 * Many square thumbnails in one response: a little-endian u32 count, one u32 byte length per
 * hash (0 when it's missing), then the files back to back.
 */
export async function squareBatch(hashes: string[], size: Square): Promise<Uint8Array<ArrayBuffer>> {
  const parts = await Promise.all(
    hashes.map(async (hash) => {
      if (!/^[a-f0-9]{32}$/.test(hash)) return null
      const file = Bun.file(squarePath(hash, size))
      if (await file.exists()) return new Uint8Array(await file.arrayBuffer())
      const asset = getAsset(hash)
      return asset ? await square(asset, size).catch(() => null) : null
    }),
  )
  const header = new Uint32Array(1 + parts.length)
  header[0] = parts.length
  let total = header.byteLength
  parts.forEach((p, i) => {
    header[i + 1] = p?.byteLength ?? 0
    total += p?.byteLength ?? 0
  })
  const out = new Uint8Array(total)
  out.set(new Uint8Array(header.buffer), 0)
  let offset = header.byteLength
  for (const p of parts) {
    if (!p) continue
    out.set(p, offset)
    offset += p.byteLength
  }
  return out
}

/** Makes missing square thumbnails in the background, a few at a time. */
export async function backfillSquares() {
  const assets = db.query("select hash, width, height, mime, scale from assets").all() as Asset[]
  let made = 0
  const queue = assets.flatMap((asset) =>
    SQUARES.filter((size) => !existsSync(squarePath(asset.hash, size))).map((size) => ({ asset, size })),
  )
  if (!queue.length) return
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      await square(job.asset, job.size).catch(() => null)
      made++
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  console.log(`made ${made} square thumbnails`)
}

/**
 * Pixel density from the file. macOS screenshots are PNGs that record 144 DPI for 2x displays.
 * Only PNGs with a whole multiple of 72 DPI count: photos often claim 300 DPI for print, which says nothing about screens.
 */
function densityScale(meta: Metadata): number {
  if (meta.format !== "png" || !meta.density) return 1
  const ratio = meta.density / 72
  const whole = Math.round(ratio)
  return whole >= 2 && whole <= 4 && Math.abs(ratio - whole) < 0.05 ? whole : 1
}

/** Smallest stored file at least `want` pixels wide. */
export function pickTier(asset: Asset, want: number): { path: string; mime: string } {
  for (const tier of TIERS) {
    if (asset.width > tier && want <= tier && existsSync(assetPath(asset.hash, tier))) {
      return { path: assetPath(asset.hash, tier), mime: "image/webp" }
    }
  }
  return { path: assetPath(asset.hash, "full"), mime: asset.mime }
}
