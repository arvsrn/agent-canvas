import sharp from "sharp"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { ASSET_DIR, db } from "./db"

export const TIERS = [256, 1024] as const
export type Tier = (typeof TIERS)[number] | "full"

export type Asset = { hash: string; width: number; height: number; mime: string }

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
  return (db.query("select hash, width, height, mime from assets where hash = ?").get(hash) as Asset | null) ?? null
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
  const asset = { hash, width: meta.width, height: meta.height, mime: MIME[format]! }
  db.query("insert into assets (hash, width, height, mime, bytes, created_at) values (?, ?, ?, ?, ?, ?)").run(
    hash,
    asset.width,
    asset.height,
    asset.mime,
    data.byteLength,
    Date.now(),
  )
  return asset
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
