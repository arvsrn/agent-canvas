<script lang="ts">
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import Menu from "./Menu.svelte"
  import Pill from "./Pill.svelte"

  let open = $state(false)

  function go(id: string) {
    open = false
    window.dispatchEvent(new CustomEvent("agent-canvas:navigate", { detail: `/f/${encodeURIComponent(id)}` }))
  }

  async function copyLink() {
    await navigator.clipboard.writeText(location.href.split("?")[0]!)
    copied = true
    setTimeout(() => (copied = false), 1200)
  }
  let copied = $state(false)
</script>

<Menu bind:open>
  {#snippet trigger()}
    <Pill onclick={() => (open = !open)} active={open}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.3" /><rect x="4.5" y="4.5" width="3" height="3" rx="0.6" fill="currentColor" /><rect x="8.5" y="4.5" width="3" height="3" rx="0.6" fill="currentColor" opacity=".5" /><rect x="4.5" y="8.5" width="3" height="3" rx="0.6" fill="currentColor" opacity=".5" /></svg>
      <span class="name">{doc.file?.name ?? "agent-canvas"}</span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 4 5 6.5 7.5 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </Pill>
  {/snippet}
  <div class="heading">Canvases</div>
  {#each doc.files as file (file.id)}
    <button class="item" class:current={file.id === doc.fileId} onclick={() => go(file.id)}>
      <span class="label">{file.name}</span>
      <span class="hint">{ago(file.updatedAt)}</span>
    </button>
  {:else}
    <div class="heading">None yet</div>
  {/each}
  {#if doc.file}
    <div class="divider"></div>
    <button class="item" onclick={copyLink}><span class="label">{copied ? "Copied" : "Copy link"}</span></button>
  {/if}
</Menu>

<style>
  .name {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
