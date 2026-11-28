<script lang="ts">
  import { doc } from "../lib/doc.svelte"
  import { palette } from "../lib/identity.svelte"

  // World positions; the camera is applied in CSS from the variables Canvas sets.
  const cursors = $derived(
    doc.peers.filter((p) => doc.cursors[p.id]).map((p) => ({ id: p.id, name: p.name, ...doc.cursors[p.id]! })),
  )
</script>

<div class="pan">
  {#each cursors as c (c.id)}
    <div class="cursor" style="--wx:{c.x};--wy:{c.y}" style:--color={palette(c.id).solid}>
      <svg width="18" height="18" viewBox="0 0 18 18"><path d="M2 1.5 15 8.2 8.6 9.6 5.6 15.6Z" fill="var(--color)" stroke="white" stroke-width="1.2" stroke-linejoin="round" /></svg>
      <span class="name">{c.name}</span>
    </div>
  {/each}
</div>

<style>
  /* Panning moves the cursors at once; their own moves are smoothed between the 40ms updates. */
  .pan {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    transform: translate(var(--cx), var(--cy));
  }
  .cursor {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    transform: translate(calc(var(--wx) * var(--s) * 1px), calc(var(--wy) * var(--s) * 1px));
    transition: transform 60ms linear;
  }
  svg {
    display: block;
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.2));
  }
  .name {
    position: absolute;
    left: 14px;
    top: 16px;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--color);
    color: white;
    font: 500 11px/16px var(--font);
    white-space: nowrap;
  }
</style>
