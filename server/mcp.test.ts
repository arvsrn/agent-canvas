import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import sharp from "sharp"
import { DATA_DIR } from "./db"
import { fileUrl, handleMcp } from "./mcp"

const dir = DATA_DIR

let rpc = 0
async function call(name: string, args: Record<string, unknown>) {
  const res = await handleMcp(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }),
    }),
  )
  const json = (await res.json()) as any
  const text = json.result.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")
  return { text, data: json.result.structuredContent as Record<string, any> | undefined, isError: !!json.result.isError }
}

async function png(name: string, w: number, h: number, density?: number) {
  const path = join(dir, name)
  const image = sharp({ create: { width: w, height: h, channels: 3, background: "#888" } })
  await (density ? image.withMetadata({ density }) : image).png().toFile(path)
  return path
}

describe("structured results", () => {
  // OpenCode's Code Mode shows agents only the structured result, so nothing in the prose may be missing from it.
  test("warnings in the text are also in the JSON, and the summary is the text", async () => {
    await call("create_file", { id: "mcp-test", name: "MCP test" })
    await call("upsert_section", { file: "mcp-test", id: "shots", title: "Shots", columns: 3 })
    const retina = await png("retina.png", 2560, 1600, 144)
    const plain = await png("plain.png", 2560, 1600)
    const added = await call("add_images", {
      file: "mcp-test",
      section: "shots",
      images: [
        { id: "a", path: retina, title: "A" },
        { id: "b", path: plain, title: "B" },
        { id: "c", path: join(dir, "missing.png"), title: "C" },
      ],
    })
    if (added.isError) throw new Error(added.text)
    expect(added.data!.summary).toBe(added.text)
    expect(added.data!.warnings.length).toBeGreaterThan(0)
    for (const warning of added.data!.warnings) expect(added.text).toContain(warning)
    expect(added.data!.skipped[0]).toContain("missing.png")

    await call("upsert_section", { file: "mcp-test", id: "toasts", title: "Toasts", columns: 6 })
    const toast = await png("toast.png", 640, 144, 144)
    await call("add_images", {
      file: "mcp-test",
      section: "toasts",
      images: ["t1", "t2", "t3"].map((id) => ({ id, path: toast, title: id })),
    })
    const moved = await call("move_images", { file: "mcp-test", ids: ["a"], section: "toasts" })
    expect(moved.data!.warnings.length).toBe(1)
    expect(moved.data!.warnings[0]).toContain("wider than the rest of section toasts")
    expect(moved.text).toContain(moved.data!.warnings[0])
  })

  test("every tool with an output schema returns a summary", async () => {
    const res = await handleMcp(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/list", params: {} }),
      }),
    )
    const tools = ((await res.json()) as any).result.tools as { name: string; outputSchema?: { properties: Record<string, unknown> } }[]
    const structured = tools.filter((t) => t.outputSchema)
    expect(structured.length).toBeGreaterThan(5)
    for (const t of structured) expect(Object.keys(t.outputSchema!.properties)).toContain("summary")
  })
})

describe("display width", () => {
  test("shrinks a huge image without touching its scale, and the warning suggests it", async () => {
    await call("create_file", { id: "mcp-width", name: "Display width" })
    await call("upsert_section", { file: "mcp-width", id: "posters", title: "Posters", columns: 2 })
    const poster = await png("poster.png", 12000, 9000)
    const added = await call("add_images", { file: "mcp-width", section: "posters", images: [{ id: "big", path: poster, title: "Poster" }] })
    expect(added.data!.warnings.join(" ")).toContain("displayWidth")

    const updated = await call("update_images", { file: "mcp-width", images: [{ id: "big", displayWidth: 2400 }] })
    expect(updated.isError).toBe(false)
    const overview = await call("overview", { file: "mcp-width" })
    expect(overview.text).toContain("12000×9000, shown 2400 wide")
    const section = overview.data!.sections.find((s: any) => s.id === "posters")
    expect(Math.round(section.bounds.w)).toBeLessThan(2600)

    await call("update_images", { file: "mcp-width", images: [{ id: "big", displayWidth: null }] })
    expect((await call("overview", { file: "mcp-width" })).text).not.toContain("shown 2400 wide")
  })

  test("an image given a display width up front gets no size warning", async () => {
    await call("create_file", { id: "mcp-width-2", name: "Display width 2" })
    await call("upsert_section", { file: "mcp-width-2", id: "s", title: "S", columns: 2 })
    const poster = await png("poster2.png", 12000, 9000)
    const added = await call("add_images", { file: "mcp-width-2", section: "s", images: [{ id: "p", path: poster, title: "P", displayWidth: 1200 }] })
    expect(added.data!.warnings).toEqual([])
    expect(added.data!.added[0].displayWidth).toBe(1200)
  })
})

describe("in-place image replacement", () => {
  test("update_images replaces an image's file in place while keeping comments and order", async () => {
    await call("create_file", { id: "mcp-replace", name: "Replace" })
    await call("upsert_section", { file: "mcp-replace", id: "shots", title: "Shots", columns: 2 })
    const v1 = await png("replace-v1.png", 1600, 1000, 144)
    const v2 = await png("replace-v2.png", 1800, 1200, 144)
    const other = await png("replace-other.png", 1600, 1000, 144)
    await call("add_images", {
      file: "mcp-replace",
      section: "shots",
      images: [
        { id: "shot-1", path: v1, title: "Shot 1" },
        { id: "shot-2", path: other, title: "Shot 2" },
      ],
    })
    const before = await call("overview", { file: "mcp-replace" })
    expect(before.text).toContain("1600×1000 @2x")

    const replaced = await call("update_images", {
      file: "mcp-replace",
      images: [{ id: "shot-1", path: v2 }],
    })
    expect(replaced.isError).toBe(false)
    expect(replaced.text).toContain("1800×1200 @2x")
    expect(replaced.text).toContain("call view")

    const after = await call("overview", { file: "mcp-replace" })
    const ids = after.data!.sections[0].images.map((i: any) => i.id)
    expect(ids).toEqual(["shot-1", "shot-2"])
    expect(after.data!.sections[0].images[0].width).toBe(1800)
  })
})

describe("batch upsert_sections", () => {
  test("creates and places multiple sections in order in one call", async () => {
    await call("create_file", { id: "mcp-batch-sec", name: "Batch sections" })
    const res = await call("upsert_sections", {
      file: "mcp-batch-sec",
      sections: [
        { id: "light", title: "Settings, light mode", columns: 3 },
        { id: "dark", title: "Settings, dark mode", columns: 3, place: { to: "light", side: "right" } },
      ],
    })
    expect(res.isError).toBe(false)
    expect(res.data!.sections.length).toBe(2)
    expect(res.data!.sections[0].created).toBe(true)
    expect(res.data!.sections[1].created).toBe(true)
    expect(res.data!.sections[1].bounds.x).toBeGreaterThan(res.data!.sections[0].bounds.x)

    const upd = await call("upsert_sections", {
      file: "mcp-batch-sec",
      sections: [{ id: "dark", columns: 2 }],
    })
    expect(upd.data!.sections[0].created).toBe(false)
    expect(upd.text).toContain("call view")
  })
})

describe("links", () => {
  test("say whether they point at an image or a section", () => {
    expect(fileUrl("f", { image: "a" })).toEndWith("/f/f?image=a")
    expect(fileUrl("f", { section: "s" })).toEndWith("/f/f?section=s")
    expect(fileUrl("f", { section: "s" }, { imageExists: () => true })).toEndWith("/f/f?section=s")
    expect(fileUrl("f")).toEndWith("/f/f")
  })
})
