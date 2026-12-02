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

{#snippet pageIcon()}
  <svg class="page-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M3.5 2.5V13.5H12.5V6.5L6.5 2.5H3.5ZM6.5 2.5L8.5 8.5L12.5 6.5"
      stroke="currentColor"
      stroke-width="1"
      stroke-linejoin="round"
    />
  </svg>
{/snippet}

{#snippet checkIcon()}
  <svg class="check-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M10.5681 4.74789C10.635 4.63331 10.7446 4.54998 10.8729 4.51622C11.0011 4.48247 11.1376 4.50105 11.2521 4.56789C11.3667 4.63472 11.45 4.74433 11.4838 4.87261C11.5175 5.00088 11.499 5.13731 11.4321 5.25189L7.93213 11.2519C7.89164 11.3213 7.83503 11.3799 7.76708 11.4227C7.69914 11.4656 7.62187 11.4915 7.54182 11.4981C7.46176 11.5048 7.38128 11.4921 7.30718 11.4611C7.23308 11.43 7.16755 11.3816 7.11613 11.3199L4.61613 8.31989C4.535 8.21763 4.49707 8.08771 4.51045 7.95786C4.52382 7.82802 4.58745 7.70856 4.68772 7.62499C4.788 7.54143 4.91698 7.50039 5.0471 7.51065C5.17723 7.52091 5.29819 7.58164 5.38413 7.67989L7.42713 10.1319L10.5681 4.74789Z"
      fill="currentColor"
    />
  </svg>
{/snippet}

<Menu
  bind:open
  placement="top"
  align="center"
  offset={6}
  width="min(262px, calc(100vw - 24px))"
  radius="10px"
  gap="2px"
>
  {#snippet trigger()}
    <div class="pill">
      <button
        class="trigger"
        data-open={open || undefined}
        onclick={() => (open = !open)}
        aria-label="Switch canvas"
        aria-expanded={open}
      >
        {@render pageIcon()}
        <span class="name">{doc.file?.name ?? "agent-canvas"}</span>
      </button>
    </div>
  {/snippet}

  {#each doc.files as file (file.id)}
    {@const active = file.id === doc.fileId}
    <a class="file" class:active href={href(file.id)} onclick={(e) => go(e, file.id)}>
      <span class="row-icon">{@render pageIcon()}</span>
      <span class="text">
        <span class="file-name">{file.name}</span>
        <span class="file-meta">{ago(file.updatedAt)}</span>
      </span>
      {#if active}
        <span class="row-check">{@render checkIcon()}</span>
      {/if}
    </a>
  {:else}
    <div class="empty">No canvases yet</div>
  {/each}
</Menu>

<style>
  .pill {
    display: flex;
    align-items: center;
    padding: 4px;
    border-radius: 12px;
    background: var(--surface-floating);
    box-shadow: var(--shadow-elevated);
  }
  .trigger {
    box-sizing: border-box;
    display: inline-flex;
    justify-content: center;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 4px 10px 4px 6px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    font-weight: 450;
    line-height: 20px;
    cursor: default;
    user-select: none;
    outline: none;
  }
  .trigger:hover,
  .trigger[data-open="true"] {
    background: var(--surface-menu-hover);
  }
  .page-icon {
    display: block;
    flex: none;
    color: var(--text-3);
  }
  .name {
    max-width: min(260px, calc(100vw - 80px));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file {
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    gap: 4px;
    width: 100%;
    flex-shrink: 0;
    padding: 4px 10px 4px 6px;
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
  .file.active {
    padding-right: 6px;
  }
  .file:hover,
  .file:focus-visible {
    background: var(--surface-menu-hover);
  }
  .row-icon,
  .row-check {
    display: flex;
    align-items: center;
    padding: 2px 0;
    flex: none;
  }
  .check-icon {
    display: block;
    color: var(--icon-check);
  }
  .text {
    display: flex;
    flex-direction: column;
    justify-content: center;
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
    font-size: 13px;
    font-weight: 450;
    line-height: 20px;
    color: var(--text);
  }
  .file-meta {
    font-size: 11px;
    font-weight: 450;
    line-height: 16px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .empty {
    padding: 6px 8px;
    font-size: 12px;
    color: var(--text-3);
  }
</style>