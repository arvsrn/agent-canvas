import { describe, expect, test } from "bun:test"
import type { ServerMessage } from "../shared/types"
import * as store from "./store"

const fakeAsset = (n: number) => ({ hash: String(n).padStart(32, "a"), width: 800, height: 600, scale: 2 })

describe("store", () => {
  test("section ordering, moveImages, and single-emit on addImages", () => {
    store.createFile({ id: "f1", name: "Test" })
    store.upsertSection("f1", { id: "s1", title: "One" })
    store.upsertSection("f1", { id: "s2", title: "Two" })

    const events: ServerMessage[] = []
    const off = store.subscribe("f1", (m) => events.push(m))

    store.addImages(
      "f1",
      [
        { id: "a", title: "A", asset: fakeAsset(1) },
        { id: "b", title: "B", asset: fakeAsset(2) },
        { id: "c", title: "C", asset: fakeAsset(3) },
      ],
      { section: "s1" },
    )
    // Each added image should be emitted exactly once (not duplicated by applyOrder)
    const emittedIds = events.filter((e) => e.t === "image").map((e) => e.image.id)
    expect(emittedIds).toEqual(["a", "b", "c"])

    // Insert before "b"
    store.addImages("f1", [{ id: "x", title: "X", asset: fakeAsset(4) }], { section: "s1", before: "b" })
    expect(store.listImages("f1").map((i) => i.id)).toEqual(["a", "x", "b", "c"])

    // Move "x" to section s2
    store.moveImages("f1", ["x"], { section: "s2" })
    expect(
      store
        .listImages("f1")
        .filter((i) => i.section === "s1")
        .map((i) => i.id),
    ).toEqual(["a", "b", "c"])
    expect(
      store
        .listImages("f1")
        .filter((i) => i.section === "s2")
        .map((i) => i.id),
    ).toEqual(["x"])

    off()
  })

  test("renaming an image retargets its comments", () => {
    store.createFile({ id: "f2", name: "Comments" })
    store.upsertSection("f2", { id: "s1", title: "One" })
    store.addImages("f2", [{ id: "old", title: "Old", asset: fakeAsset(10) }], { section: "s1" })
    store.createComment("f2", {
      anchor: { image: "old", x: 0.5, y: 0.5 },
      body: "looks good",
      author: { id: "u1", name: "Alice" },
    })

    store.updateImages("f2", [{ id: "old", newId: "renamed" }])
    const comments = store.listComments("f2")
    expect(comments[0]?.anchor.image).toBe("renamed")
  })

  test("replacing an image's asset keeps its position and comments", () => {
    store.createFile({ id: "f-replace", name: "Replace" })
    store.upsertSection("f-replace", { id: "s1", title: "One" })
    store.addImages(
      "f-replace",
      [
        { id: "first", title: "First", asset: fakeAsset(20) },
        { id: "second", title: "Second", asset: fakeAsset(21) },
      ],
      { section: "s1" },
    )
    store.createComment("f-replace", {
      anchor: { image: "first", x: 0.25, y: 0.5 },
      body: "fix padding",
      author: { id: "u1", name: "Alice" },
    })

    const nextAsset = { hash: "b".repeat(32), width: 1200, height: 900, scale: 1 }
    const [updated] = store.updateImages("f-replace", [{ id: "first", asset: nextAsset }])
    expect(updated!.asset).toBe(nextAsset.hash)
    expect(updated!.width).toBe(1200)
    expect(updated!.height).toBe(900)
    expect(updated!.scale).toBe(1)
    expect(updated!.order).toBe(0)
    expect(store.listImages("f-replace").map((i) => i.id)).toEqual(["first", "second"])
    expect(store.listComments("f-replace")[0]?.anchor.image).toBe("first")
  })
})

describe("moving a section out of a stack", () => {
  test("the section below takes its slot, side partners follow, and swapping with the next one works", () => {
    store.createFile({ id: "stack", name: "Stack" })
    store.upsertSection("stack", { id: "a", title: "A", x: 0, y: 0 })
    store.upsertSection("stack", { id: "b", title: "B", place: { to: "a", side: "below" } })
    store.upsertSection("stack", { id: "b-dark", title: "B dark", place: { to: "b", side: "right" } })
    store.upsertSection("stack", { id: "c", title: "C", place: { to: "b", side: "below" } })

    // Put b first: c closes up under a, b-dark stays beside b.
    store.upsertSection("stack", { id: "b", place: { to: "a", side: "above" } })
    const place = (id: string) => store.getSection("stack", id)!.place
    expect(place("c")).toMatchObject({ to: "a", side: "below" })
    expect(place("b-dark")).toMatchObject({ to: "b", side: "right" })

    // Move c below its old child's slot without a loop error.
    store.upsertSection("stack", { id: "d", title: "D", place: { to: "c", side: "below" } })
    store.upsertSection("stack", { id: "c", place: { to: "d", side: "below" } })
    expect(place("d")).toMatchObject({ to: "a", side: "below" })
    expect(place("c")).toMatchObject({ to: "d", side: "below" })

    // A pinned section keeps its stack when moved.
    store.upsertSection("stack", { id: "a", x: 500, y: 500 })
    expect(place("d")).toMatchObject({ to: "a", side: "below" })
  })
})

describe("ids", () => {
  test("a section and an image can share an id, but two images can't", () => {
    store.createFile({ id: "ids", name: "Ids" })
    store.upsertSection("ids", { id: "overview-light", title: "Overview, light mode" })
    store.addImages("ids", [{ id: "overview-light", title: "Overview", asset: fakeAsset(9) }], { section: "overview-light" })
    expect(store.getImage("ids", "overview-light")?.section).toBe("overview-light")
    expect(() => store.addImages("ids", [{ id: "overview-light", title: "Again", asset: fakeAsset(9) }], { section: "overview-light" })).toThrow(
      'already an image "overview-light"',
    )
    expect(() => store.upsertSection("ids", { id: "x", title: "X" })).not.toThrow()
  })
})
