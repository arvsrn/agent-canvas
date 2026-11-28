import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ServerMessage } from "../shared/types"

const dir = mkdtempSync(join(tmpdir(), "agent-canvas-test-"))
process.env.AGENT_CANVAS_DATA = dir
const store = await import("./store")

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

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
})
