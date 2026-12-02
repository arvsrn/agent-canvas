<script lang="ts">
  import { anchorRect, union, type Rect } from "../../../shared/layout"
  import type { Comment } from "../../../shared/types"
  import { worldToScreen, view, fitRect } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import { palette } from "../lib/identity.svelte"
  import { prefs } from "../lib/prefs.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"
  import Composer from "./Composer.svelte"
  import Thread from "./Thread.svelte"

  /** x, y: the world point the pin sits on. Pins are placed by CSS from the camera variables Canvas sets. */
  type Item = { comment: Comment; rect: Rect; x: number; y: number; area: boolean }
  type Cluster = { items: Item[]; x: number; y: number }

  const CLUSTER_RADIUS = 30

  const items = $derived.by(() => {
    void doc.version
    const lay = doc.layout
    const out: Item[] = []
    for (const comment of doc.comments) {
      const focused = ui.open === comment.id || ui.draft?.editingId === comment.id
      if (!prefs.showAddressed && comment.status === "addressed" && !focused) continue
      const rect = anchorRect(comment.anchor, lay.images)
      if (!rect) continue
      const area = rect.w > 0 && rect.h > 0
      out.push({ comment, rect, x: area ? rect.x + rect.w : rect.x, y: rect.y, area })
    }
    return out
  })

  // Clustering depends on zoom but not on panning. Zoom is bucketed (8 steps per doubling) so a pinch
  // reclusters now and then rather than every frame.
  const bucket = $derived(Math.round(Math.log2(view.camera.scale) * 8))

  const groups = $derived.by(() => {
    const radius = CLUSTER_RADIUS / 2 ** (bucket / 8)
    const clusters: Cluster[] = []
    const cells = new Map<string, Cluster[]>()
    const key = (cx: number, cy: number) => `${cx},${cy}`
    for (const item of items) {
      if (item.comment.id === ui.open || item.comment.id === ui.draft?.editingId) {
        clusters.push({ items: [item], x: item.x, y: item.y })
        continue
      }
      const cx = Math.floor(item.x / radius)
      const cy = Math.floor(item.y / radius)
      let near: Cluster | undefined
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1 && !near; dx++) {
          near = cells.get(key(cx + dx, cy + dy))?.find((c) => Math.hypot(c.x - item.x, c.y - item.y) < radius)
        }
      }
      if (near) {
        near.items.push(item)
        near.x = (near.x * (near.items.length - 1) + item.x) / near.items.length
        near.y = (near.y * (near.items.length - 1) + item.y) / near.items.length
      } else {
        const cluster = { items: [item], x: item.x, y: item.y }
        clusters.push(cluster)
        const list = cells.get(key(cx, cy)) ?? []
        list.push(cluster)
        cells.set(key(cx, cy), list)
      }
    }
    return clusters
  })

  // Only pins near the viewport are in the DOM: the viewport plus at least half a screen each side,
  // snapped to half-screen steps so the set changes now and then while panning, not every frame.
  const step = $derived({ x: view.width / 2 / 2 ** (bucket / 8), y: view.height / 2 / 2 ** (bucket / 8) })
  const cellX = $derived(Math.floor(-view.camera.x / view.camera.scale / step.x))
  const cellY = $derived(Math.floor(-view.camera.y / view.camera.scale / step.y))
  const shown = $derived.by(() => {
    if (!step.x || !step.y) return groups
    const x0 = (cellX - 1) * step.x
    const y0 = (cellY - 1) * step.y
    const x1 = (cellX + 4) * step.x
    const y1 = (cellY + 4) * step.y
    return groups.filter((cluster) => {
      if (cluster.x >= x0 && cluster.x <= x1 && cluster.y >= y0 && cluster.y <= y1) return true
      const item = cluster.items[0]!
      if (cluster.items.length > 1 || !item.area) return item.comment.id === ui.open || item.comment.id === ui.draft?.editingId
      const r = item.rect
      return r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0
    })
  })

  const openItem = $derived(items.find((i) => i.comment.id === ui.open) ?? null)
  const openAt = $derived(openItem ? worldToScreen(openItem.x, openItem.y) : null)

  let hovered = $state<string | null>(null)
  let idle = $state(true)
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  $effect(() => {
    void view.camera
    idle = false
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => (idle = true), 1200)
  })

  /** Inline style placing an element at a world point (and optionally sizing it) via the camera CSS variables. */
  const at = (x: number, y: number, w?: number, h?: number) =>
    `--wx:${x};--wy:${y}${w === undefined ? "" : `;--ww:${w};--wh:${h}`}`

  function openCluster(cluster: Cluster) {
    let rect: Rect | null = null
    for (const item of cluster.items) rect = union(rect, item.rect)
    if (!rect) return
    const pad = 60 / view.camera.scale
    const minSize = (CLUSTER_RADIUS * 6) / view.camera.scale
    const w = Math.max(rect.w, minSize)
    const h = Math.max(rect.h, minSize)
    fitRect({ x: rect.x + rect.w / 2 - w / 2 - pad, y: rect.y + rect.h / 2 - h / 2 - pad, w: w + pad * 2, h: h + pad * 2 }, 8, true)
  }

  function authors(cluster: Cluster) {
    const seen = new Map<string, string>()
    for (const item of cluster.items) seen.set(item.comment.author.id, item.comment.author.name)
    return [...seen.keys()].slice(0, 3)
  }

  const stop = (e: Event) => e.stopPropagation()
  const draftRect = $derived.by(() => {
    void doc.version
    if (!ui.draft) return null
    return anchorRect(ui.draft.anchor, doc.layout.images)
  })
  const draftAt = $derived.by(() => {
    if (!draftRect) return null
    const area = draftRect.w > 0 && draftRect.h > 0
    return { area, ...worldToScreen(area ? draftRect.x + draftRect.w : draftRect.x, draftRect.y) }
  })
</script>

<div class="layer">
  {#each shown as cluster (cluster.items.map((i) => i.comment.id).join(","))}
    {#if cluster.items.length === 1}
      {@const item = cluster.items[0]!}
      {@const c = item.comment}
      {@const editing = ui.draft?.editingId === c.id}
      {@const selected = ui.open === c.id || editing}
      {@const active = selected || hovered === c.id}
      {#if item.area}
        <div
          class="area world"
          class:active
          class:addressed={c.status === "addressed"}
          style={at(item.rect.x, item.rect.y, item.rect.w, item.rect.h)}
          style:--color={palette(c.author.id).solid}
        ></div>
      {/if}
      {@const expanded = hovered === c.id && !selected}
      <div class="world" class:raised={active} style={at(item.x, item.y)}>
        <button
          class="pin"
          class:active={selected}
          class:expanded
          class:addressed={c.status === "addressed"}
          onpointerdown={stop}
          onclick={() => {
            ui.draft = null
            ui.open = ui.open === c.id ? null : c.id
          }}
          onpointerenter={() => (hovered = c.id)}
          onpointerleave={() => hovered === c.id && (hovered = null)}
          aria-label="Comment by {c.author.name}"
        >
          <span class="pin-avatar">
            <Avatar id={c.author.id} size={24} />
          </span>
          <span class="pin-reveal" aria-hidden={!expanded}>
            <span class="pin-card">
              <span class="pin-head">
                <span class="pin-name">{c.author.name}</span>
                <span class="pin-time">{ago(c.createdAt)}</span>
              </span>
              <span class="pin-body">{c.body}</span>
            </span>
          </span>
          {#if c.status === "read"}
            <span class="badge read" title="Seen"></span>
          {:else if c.status === "addressed"}
            <span class="badge done" title="Addressed"></span>
          {/if}
        </button>
      </div>
    {:else}
      {@const showCount = !idle || hovered === cluster.items[0]!.comment.id}
      <div class="world" style={at(cluster.x, cluster.y)}>
        <button
          class="cluster"
          onpointerdown={stop}
          onclick={() => openCluster(cluster)}
          onpointerenter={() => (hovered = cluster.items[0]!.comment.id)}
          onpointerleave={() => (hovered = null)}
          aria-label="{cluster.items.length} comments"
        >
          <span class="count" class:show={showCount}>{cluster.items.length}</span>
          <span class="faces" class:show={!showCount}>
            {#each authors(cluster) as id (id)}
              <Avatar {id} size={24} ring />
            {/each}
          </span>
        </button>
      </div>
    {/if}
  {/each}

  {#if openItem && openAt}
    {#key openItem.comment.id}
      <Thread comment={openItem.comment} x={openAt.x} y={openAt.y} />
    {/key}
  {/if}

  {#if ui.areaReady && !ui.band}
    <div class="area-ready world" style={at(ui.areaReady.x, ui.areaReady.y)}></div>
  {/if}

  {#if ui.band}
    <div class="band world" style={at(ui.band.x, ui.band.y, ui.band.w, ui.band.h)}></div>
  {/if}

  {#if ui.draft && draftRect && draftAt}
    {#if draftAt.area}
      <div class="band world" style={at(draftRect.x, draftRect.y, draftRect.w, draftRect.h)}></div>
    {/if}
    <Composer x={draftAt.x} y={draftAt.y} />
  {/if}
</div>

<style>
  .layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  /* Placed at a world point from the camera variables, so panning and zooming restyle without rerendering. */
  .world {
    position: absolute;
    left: 0;
    top: 0;
    transform: translate(calc(var(--wx) * var(--s) * 1px + var(--cx)), calc(var(--wy) * var(--s) * 1px + var(--cy)));
  }
  .area.world,
  .band.world {
    --x0: round(nearest, calc(var(--wx) * var(--s) * 1px + var(--cx)), 1px);
    --y0: round(nearest, calc(var(--wy) * var(--s) * 1px + var(--cy)), 1px);
    --x1: round(nearest, calc((var(--wx) + var(--ww)) * var(--s) * 1px + var(--cx)), 1px);
    --y1: round(nearest, calc((var(--wy) + var(--wh)) * var(--s) * 1px + var(--cy)), 1px);
    transform: translate(var(--x0), var(--y0));
    width: max(1px, calc(var(--x1) - var(--x0)));
    height: max(1px, calc(var(--y1) - var(--y0)));
  }
  .pin,
  .cluster {
    pointer-events: auto;
    position: absolute;
    padding: 0;
    border: none;
    cursor: default;
  }
  .world.raised {
    z-index: 5;
  }
  .pin {
    display: inline-grid;
    grid-template-columns: 24px 0px;
    align-items: start;
    gap: 0;
    padding: 4px;
    transform: translate(0, -100%);
    border-radius: 16px 16px 16px 2px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--pin-shadow);
    text-align: left;
    transform-origin: 0 100%;
    animation: pin-in 0.18s cubic-bezier(0.2, 0.9, 0.2, 1);
    transition:
      grid-template-columns 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      padding 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      gap 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      border-radius 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      box-shadow 0.1s linear,
      opacity 0.1s linear;
  }
  .pin.active {
    box-shadow: var(--pin-shadow-active);
    transition:
      grid-template-columns 0.14s cubic-bezier(0.2, 0.9, 0.2, 1),
      padding 0.14s cubic-bezier(0.2, 0.9, 0.2, 1),
      gap 0.14s cubic-bezier(0.2, 0.9, 0.2, 1),
      border-radius 0.14s cubic-bezier(0.2, 0.9, 0.2, 1),
      box-shadow 0.16s ease,
      opacity 0.14s ease;
  }
  .pin.active .pin-reveal {
    transition:
      grid-template-rows 0.12s cubic-bezier(0.2, 0.9, 0.2, 1),
      opacity 0.06s ease;
  }
  .pin.expanded {
    grid-template-columns: 24px 180px;
    gap: 8px;
    padding: 12px 16px 12px 12px;
    border-radius: 13px 13px 13px 2px;
    box-shadow: var(--shadow-elevated);
  }
  .pin.addressed:not(.active):not(.expanded) {
    opacity: 0.55;
  }
  .pin.addressed .pin-avatar {
    filter: grayscale(1);
    opacity: 0.85;
  }
  .pin-avatar {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: 9999px;
    box-shadow: inset 0 0 0 1px var(--surface);
    overflow: hidden;
  }
  .pin-reveal {
    min-width: 0;
    display: grid;
    grid-template-rows: 0fr;
    overflow: hidden;
    opacity: 0;
    transition:
      grid-template-rows 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      opacity 0.08s linear;
  }
  .pin.expanded .pin-reveal {
    grid-template-rows: 1fr;
    opacity: 1;
    transition:
      grid-template-rows 0.1s cubic-bezier(0.25, 0.25, 0.4, 1),
      opacity 0.09s linear;
  }
  .pin-card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 180px;
    min-height: 0;
    overflow: hidden;
  }
  .pin-head {
    display: flex;
    align-items: baseline;
    gap: 4px;
    min-width: 0;
  }
  .pin-name {
    font-size: 11px;
    font-weight: 550;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pin-time {
    font-size: 11px;
    font-weight: 450;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-2);
    white-space: nowrap;
    flex: none;
  }
  .pin-body {
    font-size: 13px;
    font-weight: 450;
    line-height: 18px;
    letter-spacing: 0.005em;
    color: var(--text);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .badge {
    position: absolute;
    top: -1px;
    right: -1px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--surface);
    transition: opacity 0.12s ease, transform 0.12s ease;
  }
  .pin.expanded .badge {
    top: -3px;
    right: -3px;
  }
  .badge.read {
    background: var(--status-seen);
  }
  .badge.done {
    background: var(--status-addressed);
  }

  .area {
    position: absolute;
    border: 1px solid var(--color);
    background: color-mix(in srgb, var(--color) 4%, transparent);
    opacity: 0.5;
    border-radius: 0;
    transition: opacity 0.12s, background 0.12s;
  }
  .area.active {
    opacity: 1;
    background: color-mix(in srgb, var(--color) 10%, transparent);
  }
  .area.addressed:not(.active) {
    opacity: 0.25;
  }
  .band {
    position: absolute;
    border: 1px solid #2e8ef3;
    background: rgb(46 142 243 / 12%);
    border-radius: 0;
  }
  .area-ready {
    position: absolute;
    width: 28px;
    height: 28px;
    margin: -14px 0 0 -14px;
    border-radius: 50%;
    border: 2px dashed var(--accent-indicator);
    background: color-mix(in srgb, var(--accent-indicator) 18%, transparent);
    animation: area-pop 0.16s ease-out;
  }
  @keyframes area-pop {
    from {
      scale: 0.4;
      opacity: 0;
    }
    to {
      scale: 1;
      opacity: 1;
    }
  }
  @keyframes pin-in {
    from {
      opacity: 0;
      transform: translate(0, -100%) scale(0.72);
    }
    to {
      opacity: 1;
      transform: translate(0, -100%) scale(1);
    }
  }
  @keyframes cluster-in {
    from {
      opacity: 0;
      transform: translate(-50%, -50%) scale(0.68);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }
  .cluster {
    width: 64px;
    height: 64px;
    transform: translate(-50%, -50%);
    border-radius: 9999px;
    background: var(--surface);
    box-shadow: var(--pin-shadow);
    color: var(--text);
    font-family: var(--font);
    font-size: 14px;
    font-weight: 450;
    line-height: 20px;
    letter-spacing: 0.01em;
    animation: cluster-in 0.2s cubic-bezier(0.2, 0.9, 0.2, 1);
    transition: transform 0.16s cubic-bezier(0.2, 0.9, 0.2, 1), box-shadow 0.16s ease;
  }
  .cluster:hover {
    transform: translate(-50%, -50%) scale(1.06);
    box-shadow: var(--pin-shadow-active);
  }
  .count,
  .faces {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transform: scale(0.86);
    transition: opacity 0.22s ease, transform 0.22s cubic-bezier(0.2, 0.9, 0.2, 1);
  }
  .faces :global(.avatar + .avatar) {
    margin-left: -10px;
  }
  .count.show,
  .faces.show {
    opacity: 1;
    transform: scale(1);
  }
</style>