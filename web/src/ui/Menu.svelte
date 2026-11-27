<script lang="ts">
  import type { Snippet } from "svelte"

  let {
    open = $bindable(false),
    align = "left",
    trigger,
    children,
  }: { open?: boolean; align?: "left" | "right"; trigger: Snippet; children: Snippet } = $props()

  let root: HTMLDivElement

  $effect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.contains(e.target as Node)) open = false
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (open = false)
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey)
    }
  })
</script>

<div class="menu-root" bind:this={root}>
  {@render trigger()}
  {#if open}
    <div class="menu" class:right={align === "right"} role="menu">
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .menu-root {
    position: relative;
  }
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 220px;
    padding: 6px;
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    z-index: 20;
  }
  .menu.right {
    left: auto;
    right: 0;
  }
  .menu :global(.item) {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--text);
    font-size: 12px;
    text-align: left;
    cursor: default;
  }
  .menu :global(.item:hover),
  .menu :global(.item.current) {
    background: var(--fill-1);
  }
  .menu :global(.item .check) {
    width: 12px;
    flex: none;
    color: var(--text);
  }
  .menu :global(.item .label) {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .menu :global(.item .hint) {
    color: var(--text-3);
    font-size: 11px;
  }
  .menu :global(.divider) {
    height: 1px;
    margin: 6px -6px;
    background: var(--border);
  }
  .menu :global(.heading) {
    padding: 4px 8px 2px;
    font-size: 11px;
    color: var(--text-3);
  }
</style>
