import sharp from "sharp"

// Each image job gets at most two libvips threads, and decoded images aren't cached: every image is
// read once (on upload, or for a thumbnail), so a cache would only hold memory.
sharp.concurrency(2)
sharp.cache(false)

/**
 * Runs at most `max` jobs at once; the rest wait in order. `onIdle` runs once the queue has been
 * empty for a moment.
 */
export function limiter(max: number, onIdle?: () => void) {
  let running = 0
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const waiting: (() => void)[] = []
  return async function run<T>(job: () => Promise<T>): Promise<T> {
    clearTimeout(idleTimer)
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    running++
    try {
      return await job()
    } finally {
      running--
      waiting.shift()?.()
      if (!running && !waiting.length && onIdle) idleTimer = setTimeout(onIdle, 2000)
    }
  }
}

/**
 * All image processing (uploads, thumbnails, rendering for agents) goes through here, so a burst of
 * requests queues instead of using every core and a lot of memory at once. Image buffers are large and
 * short-lived, so once the work is done a full collection hands the memory back instead of holding it.
 */
export const imageWork = limiter(2, () => Bun.gc(true))
