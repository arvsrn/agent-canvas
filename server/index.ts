import type { ServerWebSocket } from "bun"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { Author, ClientMessage, Peer, ServerMessage } from "../shared/types"
import { isLocalRequest } from "./access"
import { backfillSquares, gcAssets, getAsset, ingest, pickTier, SQUARES, squareBatch, startAssetGc, type Square } from "./assets"
import { fileUrl, handleMcp } from "./mcp"
import * as store from "./store"

const PORT = Number(process.env.PORT ?? 4400)
const DIST = join(import.meta.dir, "..", "web", "dist")

type Conn = { file: string; shared: boolean; client: Author | null; cursor: { x: number; y: number } | null; off: (() => void)[] }

const rooms = new Map<string, Set<ServerWebSocket<Conn>>>()
type Watcher = (event: string, data: unknown) => void
const watchers = new Map<string, Set<Watcher>>()

function broadcastWatchers(file: string) {
  const data = JSON.stringify({ t: "watchers", count: watchers.get(file)?.size ?? 0 })
  for (const ws of rooms.get(file) ?? []) if (!ws.data.shared) ws.send(data)
}

function watchFile(req: Request, file: string) {
  store.requireFile(file)
  const enc = new TextEncoder()
  let cleanup = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(enc.encode(chunk))
        } catch {
          cleanup()
        }
      }
      const onEvent: Watcher = (event, data) => {
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      }
      const set = watchers.get(file) ?? new Set<Watcher>()
      set.add(onEvent)
      watchers.set(file, set)
      broadcastWatchers(file)
      write(`: watching ${file}\n\n`)
      const ping = setInterval(() => write(`: ping\n\n`), 25_000)
      ping.unref?.()
      let closed = false
      cleanup = () => {
        if (closed) return
        closed = true
        clearInterval(ping)
        set.delete(onEvent)
        if (!set.size) watchers.delete(file)
        broadcastWatchers(file)
        try {
          controller.close()
        } catch {}
      }
      req.signal.addEventListener("abort", cleanup, { once: true })
    },
    cancel() {
      cleanup()
    },
  })
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  })
}

function notifyReviewDone(file: string, author: Author | null) {
  const set = watchers.get(file)
  if (!set?.size) return
  const comments = store.listComments(file).filter((c) => c.status !== "addressed")
  const payload = { file, by: author?.name ?? null, comments, at: Date.now() }
  for (const fn of [...set]) fn("review.done", payload)
}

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
    const local = isLocalRequest(req)
    try {
      if (path === "/mcp") {
        if (!local) return new Response("Not found", { status: 404 })
        return await handleMcp(req)
      }

      if (path === "/ws") {
        const share = url.searchParams.get("share")
        if (share) {
          const sharedFile = store.getFileByShareToken(share)
          if (!sharedFile) return new Response("Not found", { status: 404 })
          if (server.upgrade(req, { data: { file: sharedFile.id, shared: true, client: null, cursor: null, off: [] } })) return
          return new Response("Expected a websocket", { status: 400 })
        }
        if (!local) return new Response("Not found", { status: 404 })
        const file = url.searchParams.get("file") ?? ""
        if (server.upgrade(req, { data: { file, shared: false, client: null, cursor: null, off: [] } })) return
        return new Response("Expected a websocket", { status: 400 })
      }

      if (path.startsWith("/api/")) {
        if (!local) return new Response("Not found", { status: 404 })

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

        const watchMatch = path.match(/^\/api\/files\/([^/]+)\/watch$/)
        if (watchMatch && req.method === "GET") return watchFile(req, decodeURIComponent(watchMatch[1]!))

        const shareMatch = path.match(/^\/api\/files\/([^/]+)\/share$/)
        if (shareMatch) {
          const id = decodeURIComponent(shareMatch[1]!)
          if (req.method === "GET") {
            const token = store.getShareToken(id)
            return json({ token, path: token ? `/s/${token}` : null })
          }
          if (req.method === "POST") {
            const body = (await req.json().catch(() => ({}))) as { rotate?: boolean }
            const token = store.shareFile(id, { rotate: !!body.rotate })
            return json({ token, path: `/s/${token}` })
          }
          if (req.method === "DELETE") {
            store.unshareFile(id)
            return json({ ok: true })
          }
        }
        return new Response("Not found", { status: 404 })
      }

      const assetMatch = path.match(/^\/assets\/([a-f0-9]{32})$/)
      if (assetMatch) {
        const hash = assetMatch[1]!
        if (!local) {
          const token = url.searchParams.get("share") ?? ""
          const sharedFile = store.getFileByShareToken(token)
          if (!sharedFile || !store.fileHasAsset(sharedFile.id, hash)) return new Response("Not found", { status: 404 })
        }
        const asset = getAsset(hash)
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
        let hashes = (url.searchParams.get("h") ?? "").split(",").filter(Boolean).slice(0, 256)
        if (!SQUARES.includes(size) || !hashes.length) return new Response("Bad request", { status: 400 })
        if (!local) {
          const token = url.searchParams.get("share") ?? ""
          const sharedFile = store.getFileByShareToken(token)
          if (!sharedFile) return new Response("Not found", { status: 404 })
          hashes = hashes.map((h) => (store.fileHasAsset(sharedFile.id, h) ? h : ""))
        }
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
        if (!local) {
          const sharePage = path.match(/^\/s\/([A-Za-z0-9_-]{16,64})$/)
          if (!sharePage || !store.getFileByShareToken(sharePage[1]!)) return new Response("Not found", { status: 404 })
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
      const { file, shared } = ws.data
      const room = rooms.get(file) ?? new Set()
      room.add(ws)
      rooms.set(file, room)
      ws.data.off.push(store.subscribe(file, (message) => send(ws, message)))
      if (!shared) {
        ws.data.off.push(store.subscribeGlobal((message) => send(ws, message)))
        send(ws, { t: "files", files: store.listFiles() })
      }
      const doc = store.getDoc(file)
      send(ws, doc ? { t: "snapshot", doc } : { t: "missing" })
      if (!shared) send(ws, { t: "watchers", count: watchers.get(file)?.size ?? 0 })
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
          case "review.done":
            if (!ws.data.shared) notifyReviewDone(file, ws.data.client)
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
