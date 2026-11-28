/**
 * Seeds a canvas for one case.
 *   bun eval/fixtures.ts comments <file-id>   review canvas with 6 comments (one already addressed, one vague,
 *                                             one needing an app change, one on empty canvas)
 *   bun eval/fixtures.ts reorg <file-id>      one mixed light/dark section with an error state in the middle, plus toasts
 *   bun eval/fixtures.ts review <file-id>     the review canvas without comments
 * Needs bun eval/prepare.ts first.
 */
import { join } from "node:path"
import { call, comment, UI } from "./lib"

const png = (name: string) => join(UI, `${name}.png`)

export async function reviewCanvas(file: string) {
  await call("create_file", { id: file, name: "Desktop app review" })
  await call("upsert_section", { file, id: "dialogs-light", title: "Dialogs, light mode", columns: 3 })
  await call("upsert_section", { file, id: "dialogs-dark", title: "Dialogs, dark mode", columns: 3, place: { to: "dialogs-light", side: "right" } })
  await call("upsert_section", { file, id: "toasts", title: "Toasts", columns: 6, place: { to: "dialogs-light", side: "below" } })
  await call("upsert_section", { file, id: "empty-states", title: "Empty states", columns: 2, place: { to: "toasts", side: "below" } })
  const titles: Record<string, string> = {
    "delete-session": "Delete session confirmation",
    "settings-general": "Settings dialog, General tab",
    "settings-providers": "Settings dialog, Providers tab, no API keys added",
    "model-picker": "Model picker, search empty",
    "share-session": "Share session dialog, link not created yet",
  }
  for (const theme of ["light", "dark"]) {
    await call("add_images", {
      file,
      section: `dialogs-${theme}`,
      images: Object.entries(titles).map(([id, title]) => ({
        id: `${id}-${theme}`,
        path: png(`${id}-${theme}`),
        // A deliberate mistake for a comment to point out.
        title: `${title}, ${id === "model-picker" ? "light" : theme} mode`,
      })),
    })
  }
  const toasts = ["link-copied", "session-deleted", "server-error", "update-ready"]
  const labels = ["Link copied", "Session deleted", "Couldn't reach the server", "Update ready"]
  await call("add_images", {
    file,
    section: "toasts",
    images: toasts.map((id, i) => ({ id: `toast-${id}`, path: png(`toast-${i}`), title: `Toast: ${labels[i]}, ${i % 2 ? "dark" : "light"} mode` })),
  })
  await call("add_images", {
    file,
    section: "empty-states",
    images: [
      { id: "empty-no-sessions-light", path: png("empty-light"), title: "Main window, no sessions yet, light mode" },
      { id: "empty-no-sessions-dark", path: png("empty-dark"), title: "Main window, no sessions yet, dark mode" },
    ],
  })
  await call("add_images", {
    file,
    images: [{ id: "error-toast-window", path: png("connection-error-light"), title: "Main window with connection error toast", x: -3200, y: 0 }],
  })
}

export async function seedComments(file: string) {
  const ids: Record<string, string> = {}
  ids.addressed = await comment(file, { image: "share-session-light", x: 0.5, y: 0.4 }, "Title should say the link isn't created yet")
  await call("mark_comments", { file, ids: [ids.addressed], status: "addressed" })
  ids.move = await comment(file, { image: "error-toast-window", x: 0.85, y: 0.92 }, "This is floating on its own. Put it with the toasts.")
  ids.title = await comment(file, { image: "model-picker-dark", x: 0.3, y: 0.05, w: 0.4, h: 0.1 }, "wrong theme in the title")
  ids.vague = await comment(file, { image: "empty-no-sessions-light", x: 0.62, y: 0.35 }, "hm, feels empty")
  ids.red = await comment(file, { image: "delete-session-light", x: 0.55, y: 0.48, w: 0.12, h: 0.07 }, "this red is way too loud next to the cancel button")
  ids.order = await comment(file, { image: null, x: 400, y: -60 }, "can the empty states go first, above everything else?")
  return ids
}

export async function reorgCanvas(file: string) {
  await call("create_file", { id: file, name: "Desktop app screens" })
  await call("upsert_section", { file, id: "screens", title: "Desktop app screens", columns: 4 })
  const titles: Record<string, string> = {
    "delete-session": "Delete session confirmation",
    "settings-general": "Settings dialog, General tab",
    "settings-providers": "Settings dialog, Providers tab, no API keys",
    "model-picker": "Model picker, search empty",
    "share-session": "Share session dialog, link not created",
    "rename-session": "Rename session dialog",
  }
  const images: Record<string, string>[] = []
  for (const [id, title] of Object.entries(titles)) {
    for (const theme of ["light", "dark"]) images.push({ id: `${id}-${theme}`, path: png(`${id}-${theme}`), title: `${title}, ${theme} mode` })
  }
  images.splice(5, 0, { id: "connection-error-light", path: png("connection-error-light"), title: "Main window, connection error toast, light mode" })
  await call("add_images", { file, section: "screens", images })
  await call("upsert_section", { file, id: "toasts", title: "Toasts", columns: 6 })
  const ids = ["link-copied", "session-deleted", "server-error", "update-ready", "saved", "model-switched"]
  const labels = ["Link copied", "Session deleted", "Couldn't reach the server", "Update ready", "Saved", "Model switched"]
  await call("add_images", {
    file,
    section: "toasts",
    images: ids.map((id, i) => ({ id: `toast-${id}`, path: png(`toast-${i}`), title: `Toast, ${labels[i]}, ${i % 2 ? "dark" : "light"} mode` })),
  })
}

if (import.meta.main) {
  const [kind, file] = process.argv.slice(2)
  if (!file || !["comments", "reorg", "review"].includes(kind!)) {
    console.error("Usage: bun eval/fixtures.ts comments|reorg|review <file-id>")
    process.exit(1)
  }
  if (kind === "reorg") await reorgCanvas(file)
  else await reviewCanvas(file)
  if (kind === "comments") console.log(JSON.stringify(await seedComments(file)))
  else console.log(`Seeded ${file}`)
}
