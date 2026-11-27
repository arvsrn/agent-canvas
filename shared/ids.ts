export const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "")
}

export function uniqueId(base: string, taken: (id: string) => boolean, fallback = "item"): string {
  const root = slugify(base) || fallback
  if (!taken(root)) return root
  for (let i = 2; ; i++) {
    const id = `${root}-${i}`
    if (!taken(id)) return id
  }
}

export function randomId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 12)
}
