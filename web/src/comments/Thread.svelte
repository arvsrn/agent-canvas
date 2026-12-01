<script lang="ts">
  import type { Comment } from "../../../shared/types"
  import { view } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import { me } from "../lib/identity.svelte"
  import { ui } from "../lib/ui.svelte"
  import Menu from "../ui/Menu.svelte"

  let { comment, x, y }: { comment: Comment; x: number; y: number } = $props()

  let menuOpen = $state(false)

  $effect(() => {
    void comment.id
    menuOpen = false
  })

  const mine = $derived(comment.author.id === me.id)
  const status = $derived(
    comment.status === "addressed" ? "Addressed" : comment.status === "read" ? "Seen by agent" : "Not seen yet",
  )
  const edited = $derived(comment.updatedAt - comment.createdAt > 1000)
  const viewportH = $derived(view.viewportHeight || view.height)
  const left = $derived(Math.max(8, Math.min(x + 40, view.width - Math.min(312, view.width - 16) - 8)))
  const top = $derived(Math.max(8, Math.min(y - 36, viewportH - 200)))

  function startEdit() {
    const { anchor, body, id } = comment
    menuOpen = false
    ui.open = null
    ui.draft = { anchor, text: body, editingId: id }
  }

  function remove() {
    const id = comment.id
    menuOpen = false
    doc.deleteComment(id)
    ui.open = null
  }
</script>

<div class="thread" style:left="{left}px" style:top="{top}px" onpointerdown={(e) => e.stopPropagation()} role="dialog" tabindex="-1">
  <header>
    <div class="who">
      <span class="name">{comment.author.name}</span>
      <span class="time">{ago(comment.createdAt)}{edited ? " · edited" : ""}</span>
    </div>
    <div class="actions">
      {#if mine}
        <Menu bind:open={menuOpen} align="right" minWidth="132px">
          {#snippet trigger()}
            <button
              class="icon"
              data-open={menuOpen || undefined}
              onclick={() => (menuOpen = !menuOpen)}
              aria-label="Comment actions"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M5 8C5 8.55228 4.55228 9 4 9C3.44772 9 3 8.55228 3 8C3 7.44772 3.44772 7 4 7C4.55228 7 5 7.44772 5 8Z" fill="currentColor" />
                <path d="M9 8C9 8.55228 8.55228 9 8 9C7.44772 9 7 8.55228 7 8C7 7.44772 7.44772 7 8 7C8.55228 7 9 7.44772 9 8Z" fill="currentColor" />
                <path d="M13 8C13 8.55228 12.5523 9 12 9C11.4477 9 11 8.55228 11 8C11 7.44772 11.4477 7 12 7C12.5523 7 13 7.44772 13 8Z" fill="currentColor" />
              </svg>
            </button>
          {/snippet}
          <button class="item" onclick={startEdit}>
            <span class="check"></span>
            <span class="label">Edit</span>
          </button>
          <button class="item" onclick={remove}>
            <span class="check"></span>
            <span class="label">Delete</span>
          </button>
        </Menu>
      {/if}
      <button class="icon" onclick={() => (ui.open = null)} aria-label="Close">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M4.5 11.5L8 8M8 8L11.5 4.5M8 8L4.5 4.5M8 8L11.5 11.5" stroke-linecap="round" stroke="currentColor" />
        </svg>
      </button>
    </div>
  </header>

  <p class="body">{comment.body}</p>

  <div class="status" data-status={comment.status}>
    {#if comment.status === "addressed"}
      <span class="status-check" aria-hidden="true">
        <svg viewBox="0 0 10 10" width="6.5" height="6.5">
          <path d="M2 5.3 4.1 7.4 8.2 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    {:else}
      <span class="status-dot" aria-hidden="true"></span>
    {/if}
    <span>{status}</span>
  </div>
</div>

<style>
  .thread {
    pointer-events: auto;
    position: absolute;
    width: min(312px, calc(100vw - 16px));
    padding: 10px 10px 12px 14px;
    border-radius: 13px;
    background: var(--surface);
    box-shadow: var(--shadow-floating);
    color: var(--text);
    cursor: default;
    user-select: text;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .who {
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }
  .name {
    font-weight: 550;
    font-size: var(--font-size-ui);
    line-height: 16px;
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .time {
    color: var(--text-3);
    font-size: var(--font-size-ui);
    line-height: 16px;
    white-space: nowrap;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    user-select: none;
  }
  .body {
    margin: 6px 4px 0 0;
    font-size: 13px;
    line-height: 19px;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .status {
    margin-top: 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 500;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-3);
    user-select: none;
  }
  .status-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--text-faint);
    flex: none;
  }
  .status[data-status="read"] {
    color: var(--text-2);
  }
  .status[data-status="read"] .status-dot {
    background: var(--accent-indicator);
  }
  .status[data-status="addressed"] {
    color: var(--success);
  }
  .status-check {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--success);
    color: #ffffff;
    display: grid;
    place-items: center;
    flex: none;
  }
  button {
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .icon {
    width: var(--control-height);
    height: var(--control-height);
    border-radius: var(--control-radius);
    display: grid;
    place-items: center;
    color: var(--text-3);
    padding: 0;
  }
  .icon:hover,
  .icon[data-open="true"] {
    background: var(--surface-control);
    color: var(--text);
  }
</style>
