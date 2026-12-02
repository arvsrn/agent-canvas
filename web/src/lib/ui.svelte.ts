import type { Anchor } from "../../../shared/types"

export const ui = $state({
  draft: null as { anchor: Anchor; text: string; editingId?: string } | null,
  open: null as string | null,
  hoverImage: null as string | null,
  /** World rect being dragged out for an area comment. */
  band: null as { x: number; y: number; w: number; h: number } | null,
  /** World point where a touch long-press has activated area-comment mode. */
  areaReady: null as { x: number; y: number } | null,
  /** Comment id whose Thread transition should be skipped (e.g. toggling in/out of inline edit). */
  skipThreadTransition: null as string | null,
  panning: false,
  space: false,
})