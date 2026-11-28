/** Widths kept on disk next to the original for zoomed-in / mid-zoom views. */
export const TIERS = [256, 1024] as const
export type Tier = (typeof TIERS)[number] | "full"

/** Square thumbnail sizes (stretched to fill) served by /thumbs/<size> and packed into GPU atlases. */
export const SQUARES = [32, 128, 512] as const
export type Square = (typeof SQUARES)[number]

/** Smallest stored width at least `want` pixels wide, or the original `width`. */
export function tierFor(width: number, want: number): number {
  for (const tier of TIERS) {
    if (want <= tier && width > tier) return tier
  }
  return width
}
