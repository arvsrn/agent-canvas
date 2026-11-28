<script lang="ts">
  import type { Snippet } from "svelte"

  let {
    open = $bindable(false),
    align = "left",
    minWidth = "187px",
    trigger,
    children,
  }: {
    open?: boolean
    align?: "left" | "right"
    minWidth?: string
    trigger: Snippet
    children: Snippet
  } = $props()

  let root: HTMLDivElement

  $effect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (target && root.contains(target)) return
      open = false
      // Clicking the canvas to dismiss an open menu shouldn't also start a comment.
      if (target instanceof Element && target.closest(".canvas")) e.stopPropagation()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") open = false
    }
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
    <div class="menu" class:right={align === "right"} style:--menu-min-width={minWidth} role="menu">
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .menu-root {
    position: relative;
    display: flex;
    align-items: center;
  }
  .menu {
    position: absolute;
    top: calc(100% + 10px);
    left: -5px;
    z-index: 50;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    min-width: var(--menu-min-width, 187px);
    max-height: min(380px, calc(100vh - 64px));
    overflow-y: auto;
    padding: 4px;
    border: 1px solid var(--border-menu);
    border-radius: var(--popover-radius);
    background: var(--surface-menu);
    color: var(--text);
    font-size: var(--font-size-ui);
    line-height: var(--line-height-ui);
    letter-spacing: -0.005em;
    box-shadow: var(--shadow-menu);
    backdrop-filter: blur(14px);
    outline: none;
    scrollbar-width: none;
  }
  .menu::-webkit-scrollbar {
    display: none;
  }
  .menu.right {
    left: auto;
    right: -5px;
  }
  .menu :global(.item) {
    box-sizing: border-box;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 2px;
    width: 100%;
    flex-shrink: 0;
    height: var(--control-height);
    padding: 4px 12px 4px 2px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--font-size-ui);
    line-height: var(--line-height-ui);
    letter-spacing: -0.005em;
    text-align: left;
    white-space: nowrap;
    cursor: default;
    user-select: none;
    outline: none;
  }
  .menu :global(.item:hover),
  .menu :global(.item[data-highlighted="true"]) {
    border-radius: 6px;
    background: var(--accent);
    color: var(--text-on-accent);
  }
  .menu :global(.item .check) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    flex: none;
    color: inherit;
  }
  .menu :global(.item .label) {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .menu :global(.item .hint) {
    margin-left: auto;
    padding-left: 12px;
    flex: none;
    color: var(--text-3);
    font-size: var(--font-size-ui);
    line-height: var(--line-height-ui);
    font-variant-numeric: tabular-nums;
  }
  .menu :global(.item:hover .hint),
  .menu :global(.item[data-highlighted="true"] .hint) {
    color: var(--text-on-accent);
  }
  .menu :global(.divider) {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    height: 9px;
    width: 100%;
    flex-shrink: 0;
    padding: 4px 8px 4px 20px;
  }
  .menu :global(.divider::before) {
    content: "";
    display: block;
    width: 100%;
    height: 1px;
    border-radius: 7px;
    background: var(--border-divider);
  }
  .menu :global(.heading) {
    padding: 4px 8px 2px;
    font-size: var(--font-size-label);
    line-height: 16px;
    color: var(--text-3);
    user-select: none;
  }
</style>
