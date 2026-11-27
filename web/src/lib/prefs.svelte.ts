const KEY = "agent-canvas.prefs"

export type Theme = "system" | "light" | "dark"

type Prefs = {
  scrollToZoom: boolean
  rightClickToPan: boolean
  invertZoom: boolean
  showAddressed: boolean
  theme: Theme
}

const defaults: Prefs = {
  scrollToZoom: false,
  rightClickToPan: false,
  invertZoom: false,
  showAddressed: true,
  theme: "system",
}

function load(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }
  } catch {
    return { ...defaults }
  }
}

export const prefs = $state<Prefs>(load())

$effect.root(() => {
  $effect(() => {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(prefs)))
  })
})

const media = matchMedia("(prefers-color-scheme: dark)")
let systemDark = $state(media.matches)
media.addEventListener("change", () => (systemDark = media.matches))

export const theme = {
  get dark() {
    return prefs.theme === "dark" || (prefs.theme === "system" && systemDark)
  },
}
