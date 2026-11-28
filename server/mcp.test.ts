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

describe("links", () => {
  test("say whether they point at an image or a section", () => {
    expect(fileUrl("f", { image: "a" })).toEndWith("/f/f?image=a&focus=a")
    expect(fileUrl("f", { section: "s" })).toEndWith("/f/f?section=s&focus=s")
    // The old ?focus= would land on the image, so a section sharing an image's id leaves it off.
    expect(fileUrl("f", { section: "s" }, { imageExists: () => true })).toEndWith("/f/f?section=s")
    expect(fileUrl("f")).toEndWith("/f/f")
  })
})
