<script lang="ts">
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import Menu from "./Menu.svelte"

  let open = $state(false)

  function href(id: string) {
    return `/f/${encodeURIComponent(id)}`
  }

  function go(e: MouseEvent, id: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    open = false
    window.dispatchEvent(new CustomEvent("agent-canvas:navigate", { detail: href(id) }))
  }
</script>

{#snippet tick(on: boolean)}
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

<div class="card">
  <Menu bind:open minWidth="220px">
    {#snippet trigger()}
      <button class="trigger" data-open={open || undefined} onclick={() => (open = !open)} aria-label="Switch canvas">
        <!-- Runic's page icon (runic.design, icons/src/File.svelte) -->
        <svg class="brand" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M9 6H11.293L9 3.70703V6ZM13 12.5C13 13.3284 12.3284 14 11.5 14H4.5C3.67157 14 3 13.3284 3 12.5V3.5C3 2.67157 3.67157 2 4.5 2H8.5C8.63261 2 8.75975 2.05272 8.85352 2.14648L12.8535 6.14648C12.9473 6.24025 13 6.36739 13 6.5V12.5ZM4 12.5C4 12.7761 4.22386 13 4.5 13H11.5C11.7761 13 12 12.7761 12 12.5V7H8.5C8.22386 7 8 6.77614 8 6.5V3H4.5C4.22386 3 4 3.22386 4 3.5V12.5Z"
            fill="currentColor"
          />
          <path
            d="M4 12.5C4 12.7761 4.22386 13 4.5 13H11.5C11.7761 13 12 12.7761 12 12.5V7H8.5C8.22386 7 8 6.77614 8 6.5V3H4.5C4.22386 3 4 3.22386 4 3.5V12.5Z"
            fill="currentColor"
            fill-opacity="0.1"
          />
          <path d="M9 6H11.293L9 3.70703V6Z" fill="currentColor" fill-opacity="0.1" />
        </svg>
        <span class="name">{doc.file?.name ?? "agent-canvas"}</span>
        <svg class="chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path
            fill-rule="evenodd"
            clip-rule="evenodd"
            d="M3.9028 5.76969C4.06683 5.60568 4.33275 5.60568 4.49678 5.76969L6.99979 8.27271L9.50281 5.76969C9.6668 5.60568 9.93271 5.60568 10.0968 5.76969C10.2608 5.93371 10.2608 6.19964 10.0968 6.36366L7.29678 9.16366C7.218 9.24243 7.11118 9.28668 6.99979 9.28668C6.8884 9.28668 6.78157 9.24243 6.7028 9.16366L3.9028 6.36366C3.73878 6.19964 3.73878 5.93371 3.9028 5.76969Z"
            fill="currentColor"
          />
        </svg>
      </button>
    {/snippet}
    {#each doc.files as file (file.id)}
      <a class="file" href={href(file.id)} onclick={(e) => go(e, file.id)}>
        <span class="text">
          <span class="file-name">{file.name}</span>
          <span class="file-meta">Edited {ago(file.updatedAt)}</span>
        </span>
        {@render tick(file.id === doc.fileId)}
      </a>
    {:else}
      <div class="empty">No canvases yet</div>
    {/each}
  </Menu>
</div>

<style>
  .card {
    position: relative;
    display: flex;
    align-items: center;
    height: 34px;
    padding: 5px;
    border-radius: var(--floating-radius);
  }
  .card::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    border-radius: inherit;
    background: var(--surface-floating);
    border: 1px solid var(--border-floating);
    box-shadow: var(--shadow-floating);
    backdrop-filter: blur(14px);
  }
  .trigger {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--control-height);
    padding: 0 6px 0 8px;
    border: 0;
    border-radius: var(--control-radius);
    background: transparent;
    color: var(--text-strong);
    font-size: var(--font-size-ui);
    font-weight: 500;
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
  .brand {
    flex: none;
    color: var(--text-2);
  }
  .name {
    max-width: min(260px, calc(100vw - 240px));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    flex: none;
    color: var(--text-3);
    transition: transform 0.1s ease;
  }
  .trigger[data-open="true"] .chevron {
    transform: rotate(180deg);
  }
  .file {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    flex-shrink: 0;
    padding: 6px 6px 6px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    text-decoration: none;
    cursor: default;
    user-select: none;
    outline: none;
  }
  .file:hover {
    background: var(--surface-menu-hover);
  }
  .text {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .file-name,
  .file-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file-name {
    font-size: var(--font-size-ui);
    line-height: var(--line-height-ui);
    color: var(--text-strong);
  }
  .file-meta {
    font-size: var(--font-size-label);
    line-height: 14px;
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .check {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--text-strong);
  }
  .empty {
    padding: 6px 8px;
    font-size: var(--font-size-ui);
    color: var(--text-3);
  }
</style>
