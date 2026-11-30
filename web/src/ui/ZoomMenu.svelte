<script lang="ts">
  import { fitAll, minZoom, view, zoomStep, zoomTo } from "../canvas/view.svelte"
  import { prefs, type Theme } from "../lib/prefs.svelte"
  import Menu from "./Menu.svelte"

  let open = $state(false)
  let inputEl = $state<HTMLInputElement>()
  let zoomInput = $state("")
  let editing = $state(false)

  const percent = $derived(view.camera.scale < 0.01 ? (view.camera.scale * 100).toFixed(1) : Math.round(view.camera.scale * 100))

  $effect(() => {
    if (open && !editing) zoomInput = `${percent}%`
  })

  function toggle() {
    if (open) {
      applyZoomInput()
      open = false
      return
    }
    open = true
    zoomInput = `${percent}%`
    if (!matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => {
        inputEl?.focus()
        inputEl?.select()
      })
    }
  }

  function applyZoomInput() {
    const num = parseFloat(zoomInput.replace("%", ""))
    if (!Number.isNaN(num) && num > 0) {
      const clamped = Math.max(minZoom() * 100, Math.min(1600, num))
      zoomTo(clamped / 100)
    }
  }

  function onInputKeyDown(e: KeyboardEvent) {
    if (e.key === "+" || e.key === "=") {
      e.preventDefault()
      e.stopPropagation()
      zoomStep(1)
      queueMicrotask(() => {
        zoomInput = `${percent}%`
        inputEl?.select()
      })
    } else if (e.key === "-") {
      e.preventDefault()
      e.stopPropagation()
      zoomStep(-1)
      queueMicrotask(() => {
        zoomInput = `${percent}%`
        inputEl?.select()
      })
    } else if (e.key === "Enter") {
      e.preventDefault()
      applyZoomInput()
      open = false
    } else if (e.key === "Escape") {
      e.preventDefault()
      open = false
    }
  }

  const run = (fn: () => void) => () => {
    fn()
    open = false
  }

  const themes: { id: Theme; label: string }[] = [
    { id: "system", label: "System theme" },
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ]
</script>

{#snippet check(on: boolean)}
  <span class="check">
    {#if on}
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M10.5681 4.74789C10.635 4.63331 10.7446 4.54998 10.8729 4.51622C11.0011 4.48247 11.1376 4.50105 11.2521 4.56789C11.3667 4.63472 11.45 4.74433 11.4838 4.87261C11.5175 5.00088 11.499 5.13731 11.4321 5.25189L7.93213 11.2519C7.89164 11.3213 7.83503 11.3799 7.76708 11.4227C7.69914 11.4656 7.62187 11.4915 7.54182 11.4981C7.46176 11.5048 7.38128 11.4921 7.30718 11.4611C7.23308 11.43 7.16755 11.3816 7.11613 11.3199L4.61613 8.31989C4.535 8.21763 4.49707 8.08771 4.51045 7.95786C4.52382 7.82802 4.58745 7.70856 4.68772 7.62499C4.788 7.54143 4.91698 7.50039 5.0471 7.51065C5.17723 7.52091 5.29819 7.58164 5.38413 7.67989L7.42713 10.1319L10.5681 4.74789Z"
          fill="currentColor"
        />
      </svg>
    {/if}
  </span>
{/snippet}

<Menu bind:open align="right" minWidth="196px">
  {#snippet trigger()}
    <button
      class="trigger"
      data-open={open || undefined}
      onclick={toggle}
      aria-label="Zoom and view options"
    >
      <span class="value">{percent}%</span>
    </button>
  {/snippet}

  <div class="input-row">
    <span class="zoom-icon" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          fill-rule="evenodd"
          clip-rule="evenodd"
          d="M5.25973 5.79352C5.07228 5.98097 5.07228 6.28489 5.25973 6.47234C5.44719 6.65979 5.7511 6.65979 5.93856 6.47234L7.99915 4.41175L10.0597 6.47234C10.2472 6.65979 10.5511 6.65979 10.7386 6.47234C10.926 6.28489 10.926 5.98097 10.7386 5.79352L8.33856 3.39352C8.24853 3.3035 8.12644 3.25293 7.99915 3.25293C7.87184 3.25293 7.74975 3.3035 7.65973 3.39352L5.25973 5.79352ZM10.7386 10.2057C10.926 10.0182 10.926 9.71431 10.7386 9.52685C10.5511 9.3394 10.2472 9.3394 10.0597 9.52685L7.99915 11.5874L5.93856 9.52685C5.7511 9.3394 5.44719 9.3394 5.25973 9.52685C5.07228 9.71431 5.07228 10.0182 5.25973 10.2057L7.65973 12.6057C7.84719 12.7931 8.1511 12.7931 8.33856 12.6057L10.7386 10.2057Z"
          fill="currentColor"
        />
      </svg>
    </span>
    <input
      bind:this={inputEl}
      type="text"
      class="zoom-input"
      aria-label="Zoom level"
      bind:value={zoomInput}
      onkeydown={onInputKeyDown}
      onfocus={() => (editing = true)}
      onblur={() => {
        editing = false
        applyZoomInput()
      }}
    />
  </div>
  <div class="divider" aria-hidden="true"></div>
  <button class="item" onclick={() => zoomStep(1)}>{@render check(false)}<span class="label">Zoom in</span><span class="hint">+</span></button>
  <button class="item" onclick={() => zoomStep(-1)}>{@render check(false)}<span class="label">Zoom out</span><span class="hint">−</span></button>
  <button class="item" onclick={run(() => fitAll())}>{@render check(false)}<span class="label">Zoom to fit</span><span class="hint">⇧1</span></button>
  <div class="divider" aria-hidden="true"></div>
  <button class="item" onclick={run(() => zoomTo(0.5))}>{@render check(false)}<span class="label">Zoom to 50%</span></button>
  <button class="item" onclick={run(() => zoomTo(1))}>{@render check(false)}<span class="label">Zoom to 100%</span><span class="hint">⇧0</span></button>
  <button class="item" onclick={run(() => zoomTo(2))}>{@render check(false)}<span class="label">Zoom to 200%</span></button>
  <div class="divider" aria-hidden="true"></div>
  <button class="item" onclick={() => (prefs.scrollToZoom = !prefs.scrollToZoom)}>{@render check(prefs.scrollToZoom)}<span class="label">Scroll to zoom</span></button>
  <button class="item" onclick={() => (prefs.rightClickToPan = !prefs.rightClickToPan)}>{@render check(prefs.rightClickToPan)}<span class="label">Right click to pan</span></button>
  <button class="item" onclick={() => (prefs.invertZoom = !prefs.invertZoom)}>{@render check(prefs.invertZoom)}<span class="label">Invert zoom</span></button>
  <button class="item" onclick={() => (prefs.showAddressed = !prefs.showAddressed)}>{@render check(prefs.showAddressed)}<span class="label">Show addressed</span></button>
  <div class="divider" aria-hidden="true"></div>
  {#each themes as t (t.id)}
    <button class="item" onclick={() => (prefs.theme = t.id)}>{@render check(prefs.theme === t.id)}<span class="label">{t.label}</span></button>
  {/each}
</Menu>

<style>
  .trigger {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: fit-content;
    height: var(--control-height);
    padding: 0 8px;
    border: 0;
    border-radius: var(--control-radius);
    background: transparent;
    color: var(--text-2);
    font-family: inherit;
    font-size: var(--font-size-ui);
    font-weight: 400;
    line-height: var(--line-height-ui);
    cursor: default;
    user-select: none;
    outline: none;
  }
  .trigger:hover,
  .trigger[data-open="true"] {
    background: var(--surface-control);
    color: var(--text);
  }
  .value {
    font-variant-numeric: tabular-nums;
  }
  .input-row {
    box-sizing: border-box;
    display: flex;
    flex: none;
    flex-direction: row;
    align-items: center;
    gap: 2px;
    width: 100%;
    height: var(--control-height);
    padding: 4px 12px 4px 2px;
    border-radius: var(--control-radius);
    background: var(--surface-field);
    outline: 2px solid var(--accent-focus);
    outline-offset: -1px;
  }
  .zoom-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    color: var(--text-3);
  }
  .zoom-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: var(--font-size-ui);
    line-height: var(--line-height-ui);
    font-variant-numeric: tabular-nums;
    outline: none;
    cursor: default;
  }
</style>
