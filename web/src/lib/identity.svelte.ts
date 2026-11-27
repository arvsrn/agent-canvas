import { randomId } from "../../../shared/ids"

const ADJECTIVES = [
  "Amber", "Brave", "Calm", "Clever", "Cosmic", "Dusty", "Eager", "Fuzzy", "Gentle", "Golden", "Happy", "Hidden",
  "Jolly", "Kind", "Lucky", "Mellow", "Misty", "Nimble", "Quiet", "Rapid", "Rosy", "Silver", "Sleepy", "Sunny",
  "Swift", "Tidy", "Velvet", "Witty", "Zesty", "Bold",
]
const ANIMALS = [
  "Otter", "Falcon", "Panda", "Lynx", "Heron", "Koala", "Badger", "Gecko", "Moose", "Puffin", "Raccoon", "Walrus",
  "Narwhal", "Ferret", "Fox", "Owl", "Seal", "Tapir", "Yak", "Ibis", "Marten", "Quokka", "Bison", "Crane",
]

const KEY = "agent-canvas.identity"

function load(): { id: string; name: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "")
    if (saved?.id && saved?.name) return saved
  } catch {}
  const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!
  const fresh = { id: randomId("u"), name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}` }
  localStorage.setItem(KEY, JSON.stringify(fresh))
  return fresh
}

const initial = load()

export const me = $state({ id: initial.id, name: initial.name })

export function setName(name: string) {
  me.name = name.trim().slice(0, 48) || me.name
  localStorage.setItem(KEY, JSON.stringify({ id: me.id, name: me.name }))
}

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Stable colours for a person, from their id. */
export function palette(id: string) {
  const h = hash(id)
  const hue = h % 360
  const spread = 40 + ((h >>> 9) % 80)
  return {
    hue,
    solid: `oklch(0.66 0.17 ${hue})`,
    stops: [
      `oklch(0.78 0.14 ${hue})`,
      `oklch(0.62 0.2 ${(hue + spread) % 360})`,
      `oklch(0.7 0.16 ${(hue + 360 - spread / 2) % 360})`,
    ],
    angle: (h >>> 3) % 360,
    x: 20 + ((h >>> 5) % 60),
    y: 20 + ((h >>> 13) % 60),
  }
}

export function avatarBackground(id: string) {
  const p = palette(id)
  return [
    `radial-gradient(circle at ${p.x}% ${p.y}%, ${p.stops[0]} 0%, transparent 60%)`,
    `radial-gradient(circle at ${100 - p.x}% ${100 - p.y}%, ${p.stops[2]} 0%, transparent 55%)`,
    `linear-gradient(${p.angle}deg, ${p.stops[1]}, ${p.stops[2]})`,
  ].join(", ")
}
