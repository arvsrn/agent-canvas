<script lang="ts">
  import type { Snippet } from "svelte"
  let { children, onclick, active = false, label }: { children: Snippet; onclick?: () => void; active?: boolean; label?: string } = $props()
</script>

<button class="pill" class:active {onclick} aria-label={label}>{@render children()}</button>

<style>
  .pill {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 10px;
    border: none;
    border-radius: 10px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    cursor: default;
  }
  .pill:hover,
  .pill.active {
    background: color-mix(in srgb, var(--surface) 92%, var(--text));
  }
</style>
