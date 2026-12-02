<script lang="ts">
  import type { Snippet } from "svelte"

  let {
    open = $bindable(false),
    align = "left",
    placement = "bottom",
    offset = 6,
    width,
    minWidth,
    radius = "10px",
    gap = "2px",
    background = "var(--surface-menu)",
    trigger,
    children,
  }: {
    open?: boolean
    align?: "left" | "center" | "right"
    placement?: "bottom" | "top"
    offset?: number
    width?: string
    minWidth?: string
    radius?: string
    gap?: string
    background?: string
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
    <div
      class="menu"
      class:top={placement === "top"}
      class:center={align === "center"}
      class:right={align === "right"}
      style:--menu-offset="{offset}px"
      style:--menu-width={width}
      style:--menu-min-width={minWidth}
      style:--menu-radius={radius}
      style:--menu-gap={gap}
      style:--menu-bg={background}
      role="menu"
    >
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
    top: calc(100% + var(--menu-offset, 6px));
    left: 0;
    z-index: 50;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--menu-gap, 2px);
    width: var(--menu-width, auto);
    min-width: var(--menu-min-width, 0);
    max-height: calc(100vh - 80px);
    overflow-y: auto;
    padding: 4px;
    border: 0;
    border-radius: var(--menu-radius, 10px);
    background: var(--menu-bg, var(--surface-menu));
    color: var(--text);
    box-shadow: var(--shadow-elevated);
    outline: none;
    scrollbar-width: none;
  }
  .menu::-webkit-scrollbar {
    display: none;
  }
  .menu.top {
    top: auto;
    bottom: calc(100% + var(--menu-offset, 6px));
  }
  .menu.center {
    left: 50%;
    transform: translateX(-50%);
  }
  .menu.right {
    left: auto;
    right: 0;
  }
</style>