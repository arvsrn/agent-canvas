<script lang="ts">
  import type { Comment } from "../../../shared/types"
  import { view } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import { me } from "../lib/identity.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"

  let { comment, x, y }: { comment: Comment; x: number; y: number } = $props()

  let editing = $state(false)
  let draft = $state("")
  let textarea = $state<HTMLTextAreaElement>()

  const mine = $derived(comment.author.id === me.id)
  const status = $derived(
    comment.status === "addressed" ? "Addressed" : comment.status === "read" ? "Seen by agent" : "Not seen yet",
  )
  const edited = $derived(comment.updatedAt - comment.createdAt > 1000)
  const viewportH = $derived(view.viewportHeight || view.height)
  const left = $derived(Math.max(8, Math.min(x + 40, view.width - Math.min(300, view.width - 16) - 8)))
  const top = $derived(Math.max(8, Math.min(y - 36, viewportH - 200)))

  function startEdit() {
    draft = comment.body
    editing = true
    queueMicrotask(() => {
      textarea?.focus()
      textarea?.setSelectionRange(draft.length, draft.length)
      grow()
    })
  }

  function save() {
    const text = draft.trim()
    editing = false
    if (!text) {
      remove()
      return
    }
    if (text !== comment.body) doc.editComment(comment.id, text)
  }

  function remove() {
    doc.deleteComment(comment.id)
    ui.open = null
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      save()
    } else if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      editing = false
    }
  }

  function grow() {
    if (!textarea) return
    textarea.style.height = "0px"
    textarea.style.height = `${Math.min(textarea.scrollHeight, 220)}px`
  }
</script>

<div class="thread" style:left="{left}px" style:top="{top}px" onpointerdown={(e) => e.stopPropagation()} role="dialog" tabindex="-1">
  <header>
    <Avatar id={comment.author.id} size={20} />
    <div class="who">
      <span class="name">{comment.author.name}</span>
      <span class="time">{ago(comment.createdAt)}{edited ? " · edited" : ""}</span>
    </div>
    <button class="icon" onclick={() => (ui.open = null)} aria-label="Close">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none"><path d="M5.5 5.5L8 8M10.5 10.5L8 8M8 8L5.5 10.5M8 8L10.5 5.5" stroke="currentColor" stroke-linecap="round" /></svg>
    </button>
  </header>
  {#if editing}
    <textarea bind:this={textarea} bind:value={draft} oninput={grow} onkeydown={onKey} rows="1"></textarea>
    <div class="actions">
      <button class="text" onclick={() => (editing = false)}>Cancel</button>
      <button class="primary" onclick={save}>Save</button>
    </div>
  {:else}
    <p class="body">{comment.body}</p>
    <footer>
      <span class="status" data-status={comment.status}>{status}</span>
      {#if mine}
        <span class="spacer"></span>
        <button class="text" onclick={startEdit}>Edit</button>
        <button class="text danger" onclick={remove}>Delete</button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .thread {
    pointer-events: auto;
    position: absolute;
    width: min(300px, calc(100vw - 16px));
    padding: 10px 12px;
    border-radius: var(--popover-radius);
    background: var(--surface-floating);
    border: 1px solid var(--border-floating);
    box-shadow: var(--shadow-floating);
    backdrop-filter: blur(14px);
    color: var(--text);
    cursor: default;
    user-select: text;
  }
  header {
    display: flex;
    align-items: center;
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
    font-weight: 500;
    font-size: var(--font-size-ui);
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .time {
    color: var(--text-3);
    font-size: var(--font-size-label);
    white-space: nowrap;
  }
  .body {
    margin: 8px 0 0;
    font-size: 13px;
    line-height: 19px;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  footer,
  .actions {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 10px;
  }
  .actions {
    justify-content: flex-end;
  }
  .spacer {
    flex: 1;
  }
  .status {
    font-size: var(--font-size-label);
    font-weight: 500;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-control);
    color: var(--text-2);
  }
  .status[data-status="read"] {
    background: var(--accent-wash);
    color: var(--accent-indicator);
  }
  .status[data-status="addressed"] {
    background: color-mix(in srgb, var(--success) 16%, transparent);
    color: var(--success);
  }
  textarea {
    display: block;
    width: 100%;
    margin-top: 8px;
    resize: none;
    border: 1px solid var(--border-control-strong);
    border-radius: var(--control-radius);
    outline: none;
    background: var(--surface-field);
    color: var(--text);
    font: 13px/19px var(--font);
    padding: 6px 8px;
  }
  @media (pointer: coarse) {
    textarea {
      font-size: 16px;
    }
  }
  textarea:focus {
    border-color: transparent;
    outline: 2px solid var(--accent-focus);
    outline-offset: -1px;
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
  }
  .icon:hover {
    background: var(--surface-control);
    color: var(--text);
  }
  .text {
    height: var(--control-height);
    font-size: var(--font-size-ui);
    padding: 0 8px;
    border-radius: var(--control-radius);
    color: var(--text-2);
  }
  .text:hover {
    background: var(--surface-control);
    color: var(--text);
  }
  .danger:hover {
    color: var(--danger);
  }
  .primary {
    height: var(--control-height);
    font-size: var(--font-size-ui);
    font-weight: 450;
    padding: 0 10px;
    border-radius: var(--control-radius);
    background: var(--accent);
    color: var(--text-on-accent);
  }
  .primary:hover {
    filter: brightness(1.08);
  }
</style>
