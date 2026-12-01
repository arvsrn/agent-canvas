import type { ServerWebSocket } from "bun"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { Author, ClientMessage, Peer, ServerMessage } from "../shared/types"
import { backfillSquares, gcAssets, getAsset, ingest, pickTier, SQUARES, squareBatch, startAssetGc, type Square } from "./assets"
import { fileUrl, handleMcp } from "./mcp"
import * as store from "./store"

const PORT = Number(process.env.PORT ?? 4400)
const DIST = join(import.meta.dir, "..", "web", "dist")

type Conn = { file: string; client: Author | null; cursor: { x: number; y: number } | null; off: (() => void)[] }

const rooms = new Map<string, Set<ServerWebSocket<Conn>>>()

// One store event goes to every open tab; encode it once rather than once per tab.
const encoded = new WeakMap<ServerMessage, string>()
function send(ws: ServerWebSocket<Conn>, message: ServerMessage) {
  let data = encoded.get(message)
  if (data === undefined) {
    data = JSON.stringify(message)
    encoded.set(message, data)
  }
  ws.send(data)
}

function peers(file: string): Peer[] {
  const out = new Map<string, Peer>()
  for (const ws of rooms.get(file) ?? []) {
    const c = ws.data.client
    if (!c) continue
    const existing = out.get(c.id)
    if (!existing || ws.data.cursor) out.set(c.id, { id: c.id, name: c.name, cursor: ws.data.cursor })
  }
  return [...out.values()]
}

function broadcast(file: string, message: ServerMessage, except?: ServerWebSocket<Conn>) {
  const data = JSON.stringify(message)
  for (const ws of rooms.get(file) ?? []) if (ws !== except) ws.send(data)
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } })

async function upload(req: Request, file: string) {
  const form = await req.formData()
  const blob = form.get("image")
  if (!(blob instanceof Blob)) return json({ error: 'Send the image as multipart field "image".' }, 400)
  const asset = await ingest(new Uint8Array(await blob.arrayBuffer()))
  const field = (name: string) => {
    const v = form.get(name)
    return typeof v === "string" && v !== "" ? v : undefined
  }
  const num = (name: string) => (field(name) !== undefined ? Number(field(name)) : undefined)
  const [image] = store.addImages(
    file,
    [
      {
        id: field("id"),
        title: field("title") ?? "Untitled",
        description: field("description"),
        tags: field("tags")?.split(",").map((t) => t.trim()).filter(Boolean),
        source: field("source"),
        scale: num("scale"),
        displayWidth: num("displayWidth"),
        x: num("x"),
        y: num("y"),
        asset,
      },
    ],
    { section: field("section"), index: num("index"), after: field("after"), before: field("before") },
  )
  return json({ image, url: fileUrl(file, { image: image!.id }) })
}

const server = Bun.serve<Conn>({
  port: PORT,
  idleTimeout: 120,
  async fetch(req, server) {
    const url = new URL(req.url)
    const path = url.pathname
    try {
      if (path === "/mcp") return await handleMcp(req)

      if (path === "/ws") {
        const file = url.searchParams.get("file") ?? ""
        if (server.upgrade(req, { data: { file, client: null, cursor: null, off: [] } })) return
        return new Response("Expected a websocket", { status: 400 })
      }

      if (path === "/api/files" && req.method === "GET") return json(store.listFiles())

      if (path === "/api/health") {
        return json({ ok: true, name: "agent-canvas", port: server.port, pid: process.pid, uptime: Math.round(process.uptime()), rssMB: Math.round(process.memoryUsage().rss / 1e6) })
      }

      if (path === "/api/gc" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as { minAgeMs?: number; dryRun?: boolean }
        return json(gcAssets({ minAgeMs: body.minAgeMs, dryRun: body.dryRun }))
      }

      const uploadMatch = path.match(/^\/api\/files\/([^/]+)\/images$/)
      if (uploadMatch && req.method === "POST") return await upload(req, decodeURIComponent(uploadMatch[1]!))

      const assetMatch = path.match(/^\/assets\/([a-f0-9]{32})$/)
      if (assetMatch) {
        const asset = getAsset(assetMatch[1]!)
        if (!asset) return new Response("Not found", { status: 404 })
        const want = Number(url.searchParams.get("w") ?? Infinity)
        const pick = pickTier(asset, Number.isFinite(want) ? want : Infinity)
        return new Response(Bun.file(pick.path), {
          headers: { "content-type": pick.mime, "cache-control": "public, max-age=31536000, immutable" },
        })
      }

      const squareMatch = path.match(/^\/thumbs\/(\d+)$/)
      if (squareMatch) {
        const size = Number(squareMatch[1]) as Square
        const hashes = (url.searchParams.get("h") ?? "").split(",").filter(Boolean).slice(0, 256)
        if (!SQUARES.includes(size) || !hashes.length) return new Response("Bad request", { status: 400 })
        return new Response(await squareBatch(hashes, size), {
          headers: { "content-type": "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" },
        })
      }

      if (existsSync(DIST)) {
        const candidate = join(DIST, path)
        if (path !== "/" && candidate.startsWith(DIST) && existsSync(candidate) && !candidate.endsWith("/")) {
          const file = Bun.file(candidate)
          if (await file.exists()) return new Response(file)
        }
        return new Response(Bun.file(join(DIST, "index.html")))
      }
      return new Response("Not found", { status: 404 })
    } catch (error) {
      if (error instanceof store.UserError) return json({ error: error.message }, 400)
      console.error(error)
      return json({ error: "Server error" }, 500)
    }
  },
  websocket: {
    perMessageDeflate: true,
    open(ws) {
      const { file } = ws.data
      const room = rooms.get(file) ?? new Set()
      room.add(ws)
      rooms.set(file, room)
      ws.data.off.push(store.subscribe(file, (message) => send(ws, message)))
      ws.data.off.push(store.subscribeGlobal((message) => send(ws, message)))
      send(ws, { t: "files", files: store.listFiles() })
      const doc = store.getDoc(file)
      send(ws, doc ? { t: "snapshot", doc } : { t: "missing" })
    },
    message(ws, raw) {
      let message: ClientMessage
      try {
        message = JSON.parse(String(raw))
      } catch {
        return
      }
      const { file } = ws.data
      try {
        switch (message.t) {
          case "hello":
            ws.data.client = { id: String(message.client.id).slice(0, 64), name: String(message.client.name).slice(0, 48) }
            broadcast(file, { t: "peers", peers: peers(file) })
            break
          case "rename":
            if (!ws.data.client) return
            ws.data.client.name = String(message.name).slice(0, 48)
            broadcast(file, { t: "peers", peers: peers(file) })
            break
          case "cursor":
            if (!ws.data.client) return
            ws.data.cursor = message.x === null ? null : { x: message.x, y: message.y! }
            broadcast(file, { t: "cursor", id: ws.data.client.id, cursor: ws.data.cursor }, ws)
            break
          case "comment.create":
            if (!ws.data.client) return
            store.createComment(file, { id: message.id, anchor: message.anchor, body: message.body, author: ws.data.client })
            break
          case "comment.update":
            store.editComment(file, message.id, message.body)
            break
          case "comment.delete":
            store.deleteComment(file, message.id)
            break
        }
      } catch (error) {
        if (!(error instanceof store.UserError)) console.error(error)
      }
    },
    close(ws) {
      for (const off of ws.data.off) off()
      const room = rooms.get(ws.data.file)
      room?.delete(ws)
      if (room && !room.size) rooms.delete(ws.data.file)
      else broadcast(ws.data.file, { t: "peers", peers: peers(ws.data.file) })
    },
  },
})

void backfillSquares()
startAssetGc()

console.log(`agent-canvas server on http://localhost:${server.port}  (MCP: http://localhost:${server.port}/mcp)`)
