<script lang="ts">
  import { cubicOut } from "svelte/easing"
  import type { TransitionConfig } from "svelte/transition"
  import type { Comment } from "../../../shared/types"
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import { me } from "../lib/identity.svelte"
  import { ui } from "../lib/ui.svelte"
  import Menu from "../ui/Menu.svelte"

  let { comment, x, y }: { comment: Comment; x: number; y: number } = $props()

  let menuOpen = $state(false)
  let exiting = $state(false)

  $effect(() => {
    void comment.id
    menuOpen = false
  })

  const mine = $derived(comment.author.id === me.id)
  const status = $derived(
    comment.status === "addressed" ? "Addressed" : comment.status === "read" ? "Seen" : "Unread",
  )
  const edited = $derived(comment.updatedAt - comment.createdAt > 1000)
  const left = $derived(x + 40)
  const top = $derived(y - 40)
  const originX = -24
  const originY = 24

  const reducedMotion = () =>
    typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches

  function bloom(_node: Element, params: { duration: number; dx: number; startScale: number }): TransitionConfig {
    if (reducedMotion() || ui.skipThreadTransition === comment.id || ui.draft?.editingId === comment.id) {
      if (ui.skipThreadTransition === comment.id) ui.skipThreadTransition = null
      return { duration: 0 }
    }
    const { duration, dx, startScale } = params
    return {
      duration,
      easing: cubicOut,
      css: (t) => {
        const s = startScale + (1 - startScale) * t
        const tx = dx * (1 - t)
        return `opacity: ${t}; transform: translate3d(${tx}px, 0, 0) scale(${s});`
      },
    }
  }

  function startEdit() {
    const { anchor, body, id } = comment
    menuOpen = false
    ui.draft = { anchor, text: body, editingId: id }
    ui.open = null
  }

  function remove() {
    const id = comment.id
    menuOpen = false
    doc.deleteComment(id)
    ui.open = null
  }
</script>

<div
  class="thread"
  class:exiting
  style:left="{left}px"
  style:top="{top}px"
  style:transform-origin="{originX}px {originY}px"
  in:bloom={{ duration: 200, dx: -10, startScale: 0.92 }}
  out:bloom={{ duration: 120, dx: -6, startScale: 0.96 }}
  onoutrostart={() => (exiting = true)}
  onpointerdown={(e) => e.stopPropagation()}
  role="dialog"
  tabindex="-1"
>
  <div class="attribution" class:has-menu={mine}>
    <span class="name">{comment.author.name}</span>
    <span class="time">{ago(comment.createdAt)}{edited ? " · edited" : ""}</span>
  </div>

  {#if mine}
    <div class="more-wrap">
      <Menu
        bind:open={menuOpen}
        align="right"
        placement="bottom"
        offset={4}
        width="72px"
        radius="8px"
        gap="0px"
        background="var(--surface-submenu)"
      >
        {#snippet trigger()}
          <button
            class="more"
            data-open={menuOpen || undefined}
            onclick={() => (menuOpen = !menuOpen)}
            aria-label="Comment actions"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="3" y="7" width="2" height="2" rx="1" fill="currentColor" />
              <rect x="7" y="7" width="2" height="2" rx="1" fill="currentColor" />
              <rect x="11" y="7" width="2" height="2" rx="1" fill="currentColor" />
            </svg>
          </button>
        {/snippet}
        <button class="action-item" onclick={startEdit}>Edit</button>
        <button class="action-item" onclick={remove}>Delete</button>
      </Menu>
    </div>
  {/if}

  <p class="body">{comment.body}</p>

  <span class="status" data-status={comment.status}>{status}</span>
</div>

<style>
  .thread {
    pointer-events: auto;
    position: absolute;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: min(240px, calc(100vw - 16px));
    padding: 12px 16px;
    border-radius: 13px;
    background: var(--surface);
    box-shadow: var(--shadow-elevated);
    color: var(--text);
    cursor: default;
    user-select: text;
    z-index: 6;
    will-change: transform, opacity;
  }
  .thread.exiting {
    pointer-events: none;
  }
  .attribution {
    display: flex;
    align-items: baseline;
    gap: 4px;
    min-width: 0;
  }
  .attribution.has-menu {
    padding-right: 16px;
  }
  .name {
    font-size: 11px;
    font-weight: 550;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .time {
    font-size: 11px;
    font-weight: 450;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-2);
    white-space: nowrap;
    flex: none;
  }
  .body {
    margin: 0;
    font-size: 13px;
    font-weight: 450;
    line-height: 18px;
    letter-spacing: 0.005em;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .status {
    font-size: 11px;
    font-weight: 550;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-3);
    user-select: none;
  }
  .status[data-status="read"] {
    color: var(--status-seen);
  }
  .status[data-status="addressed"] {
    color: var(--status-addressed);
  }
  .more-wrap {
    position: absolute;
    top: 10px;
    right: 10px;
    user-select: none;
  }
  .more {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-3);
    cursor: default;
    outline: none;
  }
  .more:hover,
  .more[data-open="true"] {
    color: var(--text);
    background: var(--surface-menu-hover);
  }
  .action-item {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    height: 24px;
    padding: 4px 10px 4px 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 12px;
    font-weight: 450;
    line-height: 20px;
    text-align: left;
    cursor: default;
    user-select: none;
    outline: none;
  }
  .action-item:hover {
    background: var(--surface-action-hover);
  }
</style>