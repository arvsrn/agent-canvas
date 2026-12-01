export type FileMeta = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

export type Side = "right" | "below" | "left" | "above"

/** Relative placement. Resolved at layout time, so neighbours move when a section grows. */
export type Placement = { to: string; side: Side; gap: number }

export type Section = {
  id: string
  title: string
  x: number
  y: number
  place: Placement | null
  columns: number
  gap: number
  createdAt: number
  updatedAt: number
}

export type Image = {
  id: string
  section: string | null
  order: number
  x: number
  y: number
  title: string
  description: string
  tags: string[]
  source: string
  asset: string
  width: number
  height: number
  /** Pixel density: one canvas unit is one CSS pixel, so the image is width/scale units wide. */
  scale: number
  /** Shown this many canvas units wide instead, e.g. to shrink a poster. Height keeps the aspect ratio. */
  displayWidth: number | null
  createdAt: number
  updatedAt: number
}

/** Coordinates are 0–1 fractions of the image when `image` is set, world units otherwise. */
export type Anchor = {
  image: string | null
  x: number
  y: number
  w?: number
  h?: number
}

export type CommentStatus = "open" | "read" | "addressed"

export type Author = { id: string; name: string }

export type Comment = {
  id: string
  anchor: Anchor
  body: string
  author: Author
  status: CommentStatus
  createdAt: number
  updatedAt: number
}

export type Doc = {
  file: FileMeta
  sections: Section[]
  images: Image[]
  comments: Comment[]
}

export type Peer = { id: string; name: string; cursor: { x: number; y: number } | null }

export type ClientMessage =
  | { t: "hello"; client: Author }
  | { t: "rename"; name: string }
  | { t: "cursor"; x: number; y: number }
  | { t: "cursor"; x: null; y: null }
  | { t: "comment.create"; id: string; anchor: Anchor; body: string }
  | { t: "comment.update"; id: string; body: string }
  | { t: "comment.delete"; id: string }
  | { t: "review.done" }

export type ServerMessage =
  | { t: "snapshot"; doc: Doc }
  | { t: "missing" }
  | { t: "file"; file: FileMeta }
  | { t: "files"; files: FileMeta[] }
  | { t: "section"; section: Section }
  | { t: "section.remove"; id: string }
  | { t: "image"; image: Image }
  | { t: "image.remove"; id: string }
  | { t: "comment"; comment: Comment }
  | { t: "comment.remove"; id: string }
  | { t: "peers"; peers: Peer[] }
  | { t: "cursor"; id: string; cursor: { x: number; y: number } | null }
  | { t: "watchers"; count: number }
