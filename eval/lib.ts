import { join } from "node:path"

/** The eval server by default, so test canvases never land in the real database. */
export const SERVER = process.env.AC_EVAL_SERVER ?? "http://localhost:4410"
export const OUT = join(import.meta.dir, ".out")
export const UI = join(OUT, "ui")
export const MESSY = join(OUT, "messy")
export const SHOTS = join(import.meta.dir, "fixtures", "shots")

let rpc = 0

/** Calls an MCP tool and returns its text, throwing on tool errors. */
export async function call(name: string, args: Record<string, unknown>) {
  const res = await fetch(SERVER + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }),
  })
  const json = (await res.json()) as any
  if (json.error) throw new Error(`${name}: ${JSON.stringify(json.error)}`)
  const text = json.result.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")
  if (json.result.isError) throw new Error(`${name}: ${text}`)
  return text
}

/** Leaves a comment the way the web app does, over the file's WebSocket. */
export async function comment(file: string, anchor: Record<string, unknown>, body: string, author = { id: "u-reviewer", name: "Reviewer" }) {
  const ws = new WebSocket(SERVER.replace(/^http/, "ws") + "/ws?file=" + encodeURIComponent(file))
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve)
    ws.addEventListener("error", reject)
  })
  const id = "c" + Math.random().toString(36).slice(2, 12)
  ws.send(JSON.stringify({ t: "hello", client: author }))
  ws.send(JSON.stringify({ t: "comment.create", id, anchor, body }))
  await Bun.sleep(150)
  ws.close()
  return id
}
