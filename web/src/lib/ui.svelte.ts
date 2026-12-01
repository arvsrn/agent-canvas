import type { Anchor } from "../../../shared/types"

export const ui = $state({
  draft: null as { anchor: Anchor; text: string; editingId?: string } | null,
  open: null as string | null,
  hoverImage: null as string | null,
  /** World rect being dragged out for an area comment. */
  band: null as { x: number; y: number; w: number; h: number } | null,
  /** World point where a touch long-press has activated area-comment mode. */
  areaReady: null as { x: number; y: number } | null,
  commentsOpen: false,
  panning: false,
  space: false,
})
