<script lang="ts">
  import { perf } from "./perf.svelte"

  const ms = (v: number) => v.toFixed(2)
</script>

<div class="perf" onpointerdown={(e) => e.stopPropagation()} role="status">
  <div class="row"><span>fps</span><b>{perf.fps}</b></div>
  <div class="row"><span>cpu avg / p95 / max</span><b>{ms(perf.cpuAvg)} / {ms(perf.cpuP95)} / {ms(perf.cpuMax)} ms</b></div>
  <div class="row"><span>images</span><b>{perf.images.toLocaleString()}</b></div>
  {#if perf.stats}
    {@const s = perf.stats}
    <div class="row"><span>visible</span><b>{s.visible.toLocaleString()}</b></div>
    <div class="row"><span>atlas / own / empty</span><b>{s.atlas} / {s.dedicated} / {s.placeholders}</b></div>
    <div class="row"><span>draw calls</span><b>{s.drawCalls}</b></div>
    <div class="row"><span>pages / textures</span><b>{s.pages} / {s.textureMB} MB</b></div>
    <div class="row"><span>loading</span><b>{s.loading}</b></div>
  {/if}
  <label><input type="checkbox" bind:checked={perf.continuous} /> redraw every frame</label>
</div>

<style>
  .perf {
    position: absolute;
    left: 12px;
    bottom: 12px;
    z-index: 20;
    min-width: 240px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    font: 11px/16px ui-monospace, monospace;
    color: var(--text-2);
    pointer-events: auto;
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }
  b {
    color: var(--text);
    font-weight: 500;
  }
  label {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 4px;
  }
</style>
