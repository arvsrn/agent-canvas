<script lang="ts">
  import { anchorRect, type Rect } from "../../../shared/layout"
  import type { Comment } from "../../../shared/types"
  import { worldToScreen, view, fitRect } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { palette } from "../lib/identity.svelte"
  import { prefs } from "../lib/prefs.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"
  import Composer from "./Composer.svelte"
  import Thread from "./Thread.svelte"

  type Item = { comment: Comment; rect: Rect; x: number; y: number; area: boolean }
  type Cluster = { items: Item[]; x: number; y: number }

  const CLUSTER_RADIUS = 30

  const items = $derived.by(() => {
    void doc.version
    const lay = doc.layout
    const cam = view.camera
    const out: Item[] = []
    for (const comment of doc.comments) {
      if (!prefs.showAddressed && comment.status === "addressed" && ui.open !== comment.id) continue
      const rect = anchorRect(comment.anchor, lay.images)
      if (!rect) continue
      const area = rect.w > 0 && rect.h > 0
      const p = worldToScreen(area ? rect.x + rect.w : rect.x, rect.y)
      void cam
      if (p.x < -80 || p.y < -80 || p.x > view.width + 80 || p.y > view.height + 120) {
        if (!area) continue
        const a = worldToScreen(rect.x, rect.y)
        if (a.x > view.width || a.y > view.height || p.x < 0 || a.y + rect.h * cam.scale < 0) continue
      }
      out.push({ comment, rect, x: p.x, y: p.y, area })
    }
    return out
  })

  const groups = $derived.by(() => {
    const clusters: Cluster[] = []
    for (const item of items) {
      if (item.comment.id === ui.open) {
        clusters.push({ items: [item], x: item.x, y: item.y })
        continue
      }
      const near = clusters.find(
        (c) => c.items[0]!.comment.id !== ui.open && Math.hypot(c.x - item.x, c.y - item.y) < CLUSTER_RADIUS,
      )
      if (near) {
        near.items.push(item)
        near.x = (near.x * (near.items.length - 1) + item.x) / near.items.length
        near.y = (near.y * (near.items.length - 1) + item.y) / near.items.length
      } else clusters.push({ items: [item], x: item.x, y: item.y })
    }
    return clusters
  })

  let hovered = $state<string | null>(null)
  let idle = $state(true)
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  $effect(() => {
    void view.camera
    idle = false
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => (idle = true), 1200)
  })

  function screenRect(r: Rect) {
    const p = worldToScreen(r.x, r.y)
    return { x: p.x, y: p.y, w: r.w * view.camera.scale, h: r.h * view.camera.scale }
  }

  function openCluster(cluster: Cluster) {
    let rect: Rect | null = null
    for (const item of cluster.items) {
      const r = item.rect
      rect = rect
        ? {
            x: Math.min(rect.x, r.x),
            y: Math.min(rect.y, r.y),
            w: Math.max(rect.x + rect.w, r.x + r.w) - Math.min(rect.x, r.x),
            h: Math.max(rect.y + rect.h, r.y + r.h) - Math.min(rect.y, r.y),
          }
        : { ...r }
    }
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
    void view.camera
    void doc.version
    if (!ui.draft) return null
    return anchorRect(ui.draft.anchor, doc.layout.images)
  })
</script>

<div class="layer">
  {#each groups as cluster (cluster.items.map((i) => i.comment.id).join(","))}
    {#if cluster.items.length === 1}
      {@const item = cluster.items[0]!}
      {@const c = item.comment}
      {@const active = ui.open === c.id || hovered === c.id}
      {#if item.area}
        {@const s = screenRect(item.rect)}
        <div
          class="area"
          class:active
          class:addressed={c.status === "addressed"}
          style:left="{s.x}px"
          style:top="{s.y}px"
          style:width="{s.w}px"
          style:height="{s.h}px"
          style:--color={palette(c.author.id).solid}
        ></div>
      {/if}
      <button
        class="pin"
        class:active
        class:addressed={c.status === "addressed"}
        style:left="{item.x}px"
        style:top="{item.y}px"
        onpointerdown={stop}
        onclick={() => {
          ui.draft = null
          ui.open = ui.open === c.id ? null : c.id
        }}
        onpointerenter={() => (hovered = c.id)}
        onpointerleave={() => hovered === c.id && (hovered = null)}
        aria-label="Comment by {c.author.name}"
      >
        <Avatar id={c.author.id} size={24} />
        {#if c.status === "read"}
          <span class="badge read" title="Seen by an agent"></span>
        {:else if c.status === "addressed"}
          <span class="badge done" title="Addressed by an agent">
            <svg viewBox="0 0 10 10" width="8" height="8"><path d="M2 5.2 4.1 7.2 8 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </span>
        {/if}
      </button>
      {#if hovered === c.id && ui.open !== c.id}
        <div class="preview" style:left="{item.x + 40}px" style:top="{item.y - 36}px">
          <div class="preview-name">{c.author.name}</div>
          <div class="preview-body">{c.body}</div>
        </div>
      {/if}
      {#if ui.open === c.id}
        <Thread comment={c} x={item.x} y={item.y} />
      {/if}
    {:else}
      {@const showCount = !idle || hovered === cluster.items[0]!.comment.id}
      <button
        class="cluster"
        style:left="{cluster.x}px"
        style:top="{cluster.y}px"
        onpointerdown={stop}
        onclick={() => openCluster(cluster)}
        onpointerenter={() => (hovered = cluster.items[0]!.comment.id)}
        onpointerleave={() => (hovered = null)}
        aria-label="{cluster.items.length} comments"
      >
        <span class="count" class:show={showCount}>{cluster.items.length}</span>
        <span class="faces" class:show={!showCount}>
          {#each authors(cluster) as id (id)}
            <Avatar {id} size={18} ring />
          {/each}
        </span>
      </button>
    {/if}
  {/each}

  {#if ui.band}
    {@const s = screenRect(ui.band)}
    <div class="band" style:left="{s.x}px" style:top="{s.y}px" style:width="{s.w}px" style:height="{s.h}px"></div>
  {/if}

  {#if ui.draft && draftRect}
    {@const area = draftRect.w > 0 && draftRect.h > 0}
    {@const s = screenRect(draftRect)}
    {#if area}
      <div class="band" style:left="{s.x}px" style:top="{s.y}px" style:width="{s.w}px" style:height="{s.h}px"></div>
    {/if}
    <Composer x={area ? s.x + s.w : s.x} y={s.y} />
  {/if}
</div>

<style>
  .layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .pin,
  .cluster {
    pointer-events: auto;
    position: absolute;
    padding: 0;
    border: none;
    cursor: pointer;
  }
  .pin {
    width: 32px;
    height: 32px;
    transform: translate(0, -100%);
    border-radius: 50% 50% 50% 0;
    background: var(--surface);
    box-shadow: var(--pin-shadow);
    display: grid;
    place-items: center;
    transition: transform 0.12s ease, opacity 0.12s;
    transform-origin: 0 100%;
  }
  .pin:hover,
  .pin.active {
    transform: translate(0, -100%) scale(1.08);
  }
  .pin.active {
    box-shadow: var(--pin-shadow), 0 0 0 2px var(--accent);
  }
  .pin.addressed:not(.active):not(:hover) {
    opacity: 0.55;
  }
  .badge {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--surface);
    display: grid;
    place-items: center;
    color: white;
  }
  .badge.read {
    background: var(--accent);
  }
  .badge.done {
    background: var(--success);
    width: 14px;
    height: 14px;
    top: -3px;
    right: -3px;
  }
  .area {
    position: absolute;
    border: 1.5px solid var(--color);
    background: color-mix(in srgb, var(--color) 4%, transparent);
    opacity: 0.5;
    border-radius: 2px;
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
    border: 1.5px dashed var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, transparent);
    border-radius: 2px;
  }
  .cluster {
    width: 36px;
    height: 36px;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: var(--surface);
    box-shadow: var(--pin-shadow);
    color: var(--text);
    font: 600 13px var(--font);
  }
  .cluster:hover {
    box-shadow: var(--pin-shadow), 0 0 0 2px var(--accent);
  }
  .count,
  .faces {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.3s ease;
  }
  .faces :global(.avatar + .avatar) {
    margin-left: -8px;
  }
  .count.show,
  .faces.show {
    opacity: 1;
  }
  .preview {
    position: absolute;
    max-width: 260px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    font-size: 12px;
    line-height: 16px;
    color: var(--text);
  }
  .preview-name {
    font-weight: 600;
    margin-bottom: 2px;
  }
  .preview-body {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-wrap;
  }
</style>
