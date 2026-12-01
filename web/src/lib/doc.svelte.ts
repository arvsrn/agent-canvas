import { randomId } from "../../../shared/ids"
import { layout, type Layout } from "../../../shared/layout"
import type { Anchor, ClientMessage, Comment, FileMeta, Image, Peer, Section, ServerMessage } from "../../../shared/types"
import { me } from "./identity.svelte"

type Status = "connecting" | "ready" | "missing" | "offline"

class DocState {
  fileId = $state<string | null>(null)
  shareToken = $state<string | null>(null)
  file = $state<FileMeta | null>(null)
  files = $state<FileMeta[]>([])
  status = $state<Status>("connecting")
  comments = $state.raw<Comment[]>([])
  peers = $state<Peer[]>([])
  cursors = $state<Record<string, { x: number; y: number } | null>>({})
  watchers = $state(0)
  /** Bumped on any section or image change. Sections and images are plain maps for the renderer. */
  version = $state(0)
  sections = new Map<string, Section>()
  images = new Map<string, Image>()
  /** Bumped once the first snapshot of a file has loaded. */
  loaded = $state(0)

  #layout: Layout | null = null
  #layoutVersion = -1
  #ws: WebSocket | null = null
  #bump = 0
  #lastBump = 0
  #retry = 0
  #timer: ReturnType<typeof setTimeout> | null = null

  /**
   * Section and image changes arrive one message each, often hundreds at once while an agent works.
   * Relayout for a burst of them together, and at most every 120ms while they keep coming.
   */
  #changed() {
    if (this.#bump) return
    const wait = Math.max(0, this.#lastBump + 120 - performance.now())
    this.#bump = setTimeout(() => {
      this.#bump = 0
      this.#lastBump = performance.now()
      this.version++
    }, wait) as unknown as number
  }

  get layout(): Layout {
    if (!this.#layout || this.#layoutVersion !== this.version) {
      this.#layout = layout(this.sections.values(), this.images.values())
      this.#layoutVersion = this.version
    }
    return this.#layout
  }

  open(fileId: string | null, shareToken: string | null = null) {
    if (this.fileId === fileId && this.shareToken === shareToken && this.#ws) return
    this.fileId = fileId
    this.shareToken = shareToken
    this.file = null
    this.sections.clear()
    this.images.clear()
    this.comments = []
    this.peers = []
    this.cursors = {}
    this.watchers = 0
    this.version++
    this.status = "connecting"
    this.#connect()
  }

  #connect() {
    this.#ws?.close()
    if (this.#timer) clearTimeout(this.#timer)
    const proto = location.protocol === "https:" ? "wss" : "ws"
    const query = this.shareToken
      ? `share=${encodeURIComponent(this.shareToken)}`
      : `file=${encodeURIComponent(this.fileId ?? "")}`
    const ws = new WebSocket(`${proto}://${location.host}/ws?${query}`)
    this.#ws = ws
    ws.onopen = () => {
      this.#retry = 0
      this.send({ t: "hello", client: { id: me.id, name: me.name } })
    }
    ws.onmessage = (event) => {
      if (this.#ws === ws) this.#receive(JSON.parse(event.data))
    }
    ws.onclose = () => {
      if (this.#ws !== ws) return
      this.#ws = null
      if (this.status === "ready") this.status = "offline"
      const delay = Math.min(10000, 500 * 2 ** this.#retry++)
      this.#timer = setTimeout(() => this.#connect(), delay)
    }
  }

  send(message: ClientMessage) {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(message))
  }

  #receive(m: ServerMessage) {
    switch (m.t) {
      case "files":
        this.files = m.files
        break
      case "snapshot":
        this.file = m.doc.file
        this.sections = new Map(m.doc.sections.map((s) => [s.id, s]))
        this.images = new Map(m.doc.images.map((i) => [i.id, i]))
        this.comments = m.doc.comments
        this.status = "ready"
        this.version++
        this.loaded++
        break
      case "missing":
        this.status = "missing"
        break
      case "file":
        this.file = m.file
        break
      case "section":
        this.sections.set(m.section.id, m.section)
        this.#changed()
        break
      case "section.remove":
        this.sections.delete(m.id)
        this.#changed()
        break
      case "image":
        this.images.set(m.image.id, m.image)
        this.#changed()
        break
      case "image.remove":
        this.images.delete(m.id)
        this.#changed()
        break
      case "comment": {
        const i = this.comments.findIndex((c) => c.id === m.comment.id)
        if (i >= 0) this.comments = this.comments.with(i, m.comment)
        else this.comments = [...this.comments, m.comment]
        break
      }
      case "comment.remove":
        this.comments = this.comments.filter((c) => c.id !== m.id)
        break
      case "peers":
        this.peers = m.peers
        for (const p of m.peers) if (p.id !== me.id) this.cursors[p.id] = p.cursor
        for (const id of Object.keys(this.cursors)) if (!m.peers.some((p) => p.id === id)) delete this.cursors[id]
        break
      case "cursor":
        if (m.id !== me.id) this.cursors[m.id] = m.cursor
        break
      case "watchers":
        this.watchers = m.count
        break
    }
  }

  createComment(anchor: Anchor, body: string) {
    const id = randomId("c")
    const now = Date.now()
    this.comments = [
      ...this.comments,
      { id, anchor, body, author: { id: me.id, name: me.name }, status: "open", createdAt: now, updatedAt: now },
    ]
    this.send({ t: "comment.create", id, anchor, body })
    return id
  }

  editComment(id: string, body: string) {
    const trimmed = body.trim()
    const i = this.comments.findIndex((c) => c.id === id)
    if (i >= 0 && this.comments[i]!.body !== trimmed) {
      this.comments = this.comments.with(i, { ...this.comments[i]!, body: trimmed, status: "open", updatedAt: Date.now() })
    }
    this.send({ t: "comment.update", id, body })
  }

  deleteComment(id: string) {
    this.comments = this.comments.filter((c) => c.id !== id)
    this.send({ t: "comment.delete", id })
  }

  rename(name: string) {
    this.send({ t: "rename", name })
  }

  cursor(point: { x: number; y: number } | null) {
    this.send(point ? { t: "cursor", x: point.x, y: point.y } : { t: "cursor", x: null, y: null })
  }

  finishReview() {
    this.send({ t: "review.done" })
  }
}

export const doc = new DocState()
