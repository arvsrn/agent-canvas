<script lang="ts">
  import { onMount } from "svelte"
  import { doc } from "../lib/doc.svelte"
  import { me } from "../lib/identity.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"
  import { view } from "../canvas/view.svelte"

  let { x, y }: { x: number; y: number } = $props()
  let textarea: HTMLTextAreaElement

  function submit() {
    if (!ui.draft) return
    const text = ui.draft.text.trim()
    if (!text) return
    doc.createComment(ui.draft.anchor, text)
    ui.draft = null
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      submit()
    } else if (e.key === "Escape") {
      e.preventDefault()
      ui.draft = null
    }
  }

  function grow() {
    textarea.style.height = "0px"
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`
  }

  onMount(() => {
    textarea.focus()
    grow()
  })

  const left = $derived(Math.min(x + 40, view.width - 300))
  const top = $derived(Math.max(8, Math.min(y - 36, view.height - 120)))
</script>

<div class="pin" style:left="{x}px" style:top="{y}px">
  <Avatar id={me.id} size={24} />
</div>
<div class="card" data-composer style:left="{left}px" style:top="{top}px" onpointerdown={(e) => e.stopPropagation()} role="dialog" tabindex="-1">
  <textarea
    bind:this={textarea}
    bind:value={ui.draft!.text}
    oninput={grow}
    onkeydown={onKey}
    placeholder="Add a comment"
    rows="1"
  ></textarea>
  <button class="send" disabled={!ui.draft?.text.trim()} onclick={submit} aria-label="Post comment">
    <svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
</div>

<style>
  .pin {
    position: absolute;
    width: 32px;
    height: 32px;
    transform: translate(0, -100%);
    border-radius: 50% 50% 50% 0;
    background: var(--surface);
    box-shadow: var(--pin-shadow), 0 0 0 2px var(--accent);
    display: grid;
    place-items: center;
  }
  .card {
    pointer-events: auto;
    position: absolute;
    width: 280px;
    display: flex;
    align-items: flex-end;
    gap: 6px;
    padding: 6px 6px 6px 12px;
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    cursor: default;
  }
  textarea {
    flex: 1;
    resize: none;
    border: none;
    outline: none;
    background: transparent;
    color: var(--text);
    font: 13px/20px var(--font);
    padding: 4px 0;
    min-height: 28px;
  }
  textarea::placeholder {
    color: var(--text-3);
  }
  .send {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: none;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: white;
    cursor: pointer;
  }
  .send:disabled {
    background: var(--fill-2);
    color: var(--text-3);
    cursor: default;
  }
</style>
