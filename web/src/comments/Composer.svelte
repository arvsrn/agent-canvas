<script lang="ts">
  import { onMount } from "svelte"
  import { view } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { me } from "../lib/identity.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"

  let { x, y }: { x: number; y: number } = $props()
  let textarea: HTMLTextAreaElement

  const filled = $derived((ui.draft?.text.length ?? 0) > 0)
  const canSend = $derived((ui.draft?.text.trim().length ?? 0) > 0)

  const editing = $derived(!!ui.draft?.editingId)

  function submit() {
    if (!ui.draft) return
    const text = ui.draft.text.trim()
    if (!text) return
    if (ui.draft.editingId) doc.editComment(ui.draft.editingId, text)
    else doc.createComment(ui.draft.anchor, text)
    ui.draft = null
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      submit()
    } else if (e.key === "Escape") {
      e.preventDefault()
      const id = ui.draft?.editingId ?? null
      ui.draft = null
      if (id) ui.open = id
    }
  }

  function grow() {
    textarea.style.height = "0px"
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`
  }

  onMount(() => {
    textarea.focus()
    const len = ui.draft?.text.length ?? 0
    if (len) textarea.setSelectionRange(len, len)
    grow()
  })

  const viewportH = $derived(view.viewportHeight || view.height)
  const left = $derived(Math.max(8, Math.min(x + 40, view.width - Math.min(296, view.width - 16) - 8)))
  const top = $derived(Math.max(8, Math.min(y - 36, viewportH - 120)))
</script>

<div class="pin" style:left="{x}px" style:top="{y}px">
  <Avatar id={me.id} size={24} />
</div>
<form
  class="composer"
  data-composer
  style:left="{left}px"
  style:top="{top}px"
  onpointerdown={(e) => e.stopPropagation()}
  onsubmit={(e) => {
    e.preventDefault()
    submit()
  }}
  aria-label={editing ? "Edit comment" : "New comment"}
>
  <textarea
    class="input"
    bind:this={textarea}
    bind:value={ui.draft!.text}
    oninput={grow}
    onkeydown={onKey}
    placeholder={editing ? "Edit comment" : "Add a comment"}
    aria-label={editing ? "Edit comment" : "Add a comment"}
    rows="1"
  ></textarea>
  <button
    type="submit"
    class="send"
    data-filled={filled ? "true" : undefined}
    disabled={!canSend}
    aria-label={editing ? "Save comment" : "Post comment"}
  >
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M14.4995 5C15.8802 5 16.9995 6.11929 16.9995 7.5V10.5C16.9995 11.7943 16.0159 12.8592 14.7554 12.9873L14.4995 13H3.88428L6.94189 16.0576C7.18597 16.3017 7.18597 16.6983 6.94189 16.9424C6.6978 17.1862 6.30113 17.1864 6.05713 16.9424L2.05713 12.9424C1.81335 12.6984 1.81335 12.3016 2.05713 12.0576L6.05713 8.05762C6.30113 7.81361 6.6978 7.81376 6.94189 8.05762C7.18597 8.30169 7.18597 8.69831 6.94189 8.94238L4.13428 11.75H14.4995C15.1899 11.75 15.7495 11.1904 15.7495 10.5V7.5C15.7495 6.80964 15.1899 6.25 14.4995 6.25H11.6245C11.2795 6.24976 10.9995 5.97003 10.9995 5.625C10.9995 5.27997 11.2795 5.00024 11.6245 5H14.4995Z"
        fill="currentColor"
      />
    </svg>
  </button>
</form>

<style>
  .pin {
    position: absolute;
    width: 32px;
    height: 32px;
    transform: translate(0, -100%);
    border-radius: 16px 16px 16px 2px;
    background: var(--surface);
    box-shadow: var(--pin-shadow), 0 0 0 2px var(--accent-indicator);
    display: grid;
    place-items: center;
  }
  .composer {
    pointer-events: auto;
    position: absolute;
    box-sizing: border-box;
    display: flex;
    flex-direction: row;
    align-items: flex-end;
    width: min(296px, calc(100vw - 16px));
    height: auto;
    min-height: 40px;
    padding: 6px 6px 6px 14px;
    gap: 6px;
    background: var(--surface-composer);
    border: 1px solid var(--border-composer);
    border-radius: 10px;
    box-shadow: var(--shadow-floating);
    cursor: default;
  }
  .input {
    box-sizing: border-box;
    flex: 1;
    min-width: 0;
    height: auto;
    min-height: 28px;
    max-height: 160px;
    field-sizing: content;
    margin: 0;
    padding: 4px 0;
    border: 0;
    outline: none;
    resize: none;
    overflow: auto;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 14px;
    font-weight: 400;
    font-synthesis: none;
    line-height: 20px;
    -webkit-font-smoothing: antialiased;
  }
  @media (pointer: coarse) {
    .input {
      font-size: 16px;
    }
  }
  .input::placeholder {
    color: var(--text-placeholder);
  }
  .send {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-3);
    cursor: default;
  }
  .send:hover {
    background: var(--surface-send-hover);
  }
  .send[data-filled="true"] {
    color: var(--text);
  }
  .send:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .send:disabled:hover {
    background: transparent;
  }
</style>
