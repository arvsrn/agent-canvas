<script lang="ts">
  import { fitAll, view, zoomStep, zoomTo } from "../canvas/view.svelte"
  import { prefs, type Theme } from "../lib/prefs.svelte"
  import Menu from "./Menu.svelte"
  import Pill from "./Pill.svelte"

  let open = $state(false)
  const percent = $derived(view.camera.scale < 0.01 ? (view.camera.scale * 100).toFixed(1) : Math.round(view.camera.scale * 100))
  const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+"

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
    {#if on}<svg viewBox="0 0 12 12" width="12" height="12"><path d="M2.5 6.3 5 8.6l4.5-5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>{/if}
  </span>
{/snippet}

<Menu bind:open align="right">
  {#snippet trigger()}
    <Pill onclick={() => (open = !open)} active={open} label="Zoom and view options">
      <span class="value">{percent}%</span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 4 5 6.5 7.5 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </Pill>
  {/snippet}
  <button class="item" onclick={() => zoomStep(1)}>{@render check(false)}<span class="label">Zoom in</span><span class="hint">{mod}+</span></button>
  <button class="item" onclick={() => zoomStep(-1)}>{@render check(false)}<span class="label">Zoom out</span><span class="hint">{mod}−</span></button>
  <button class="item" onclick={run(() => fitAll())}>{@render check(false)}<span class="label">Zoom to fit</span><span class="hint">⇧1</span></button>
  <div class="divider"></div>
  <button class="item" onclick={run(() => zoomTo(0.5))}>{@render check(false)}<span class="label">Zoom to 50%</span></button>
  <button class="item" onclick={run(() => zoomTo(1))}>{@render check(false)}<span class="label">Zoom to 100%</span><span class="hint">⇧0</span></button>
  <button class="item" onclick={run(() => zoomTo(2))}>{@render check(false)}<span class="label">Zoom to 200%</span></button>
  <div class="divider"></div>
  <button class="item" onclick={() => (prefs.scrollToZoom = !prefs.scrollToZoom)}>{@render check(prefs.scrollToZoom)}<span class="label">Scroll to zoom</span></button>
  <button class="item" onclick={() => (prefs.rightClickToPan = !prefs.rightClickToPan)}>{@render check(prefs.rightClickToPan)}<span class="label">Right click to pan</span></button>
  <button class="item" onclick={() => (prefs.invertZoom = !prefs.invertZoom)}>{@render check(prefs.invertZoom)}<span class="label">Invert zoom</span></button>
  <div class="divider"></div>
  <button class="item" onclick={() => (prefs.showAddressed = !prefs.showAddressed)}>{@render check(prefs.showAddressed)}<span class="label">Show addressed comments</span></button>
  <div class="divider"></div>
  {#each themes as t (t.id)}
    <button class="item" onclick={() => (prefs.theme = t.id)}>{@render check(prefs.theme === t.id)}<span class="label">{t.label}</span></button>
  {/each}
</Menu>

<style>
  .value {
    min-width: 38px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
