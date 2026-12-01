<script lang="ts">
  import type { Comment } from "../../../shared/types"
  import { focusComment } from "../canvas/view.svelte"
  import { doc } from "../lib/doc.svelte"
  import { ago } from "../lib/format"
  import { prefs } from "../lib/prefs.svelte"
  import { ui } from "../lib/ui.svelte"
  import Avatar from "../ui/Avatar.svelte"
  import Menu from "../ui/Menu.svelte"

  type Filter = "unaddressed" | "open" | "read" | "all"

  let query = $state("")
  let filter = $state<Filter>("unaddressed")
  let filterOpen = $state(false)

  /** Stable 1-based comment numbers in creation order, displayed newest-first like Figma. */
  const numbered = $derived.by(() => {
    void doc.version
    const sorted = [...doc.comments].sort((a, b) => a.createdAt - b.createdAt)
    return sorted
      .map((comment, idx) => {
        const img = comment.anchor.image ? doc.images.get(comment.anchor.image) : null
        const where = comment.anchor.image ? (img ? img.title : "Removed image") : "Canvas"
        return { comment, num: idx + 1, where, orphaned: !!comment.anchor.image && !img }
      })
      .reverse()
  })

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase()
    return numbered.filter(({ comment, num, where }) => {
      if (filter === "unaddressed" && comment.status === "addressed") return false
      if (filter === "open" && comment.status !== "open") return false
      if (filter === "read" && comment.status !== "read") return false
      if (!q) return true
      return (
        comment.body.toLowerCase().includes(q) ||
        comment.author.name.toLowerCase().includes(q) ||
        where.toLowerCase().includes(q) ||
        `#${num}`.includes(q)
      )
    })
  })

  function select(comment: Comment) {
    ui.draft = null
    ui.open = comment.id
    focusComment(comment, 260)
  }

  const filters: { id: Filter; label: string }[] = [
    { id: "unaddressed", label: "Unaddressed" },
    { id: "open", label: "Not seen yet" },
    { id: "read", label: "Seen by agent" },
    { id: "all", label: "All comments" },
  ]
</script>

{#snippet check(on: boolean)}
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

<aside class="sidebar" onpointerdown={(e) => e.stopPropagation()} aria-label="Comments">
  <header class="head">
    <span class="title">Comments</span>
    <button class="icon-btn" onclick={() => (ui.commentsOpen = false)} aria-label="Close comments">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      </svg>
    </button>
  </header>

  <div class="toolbar">
    <div class="search-wrap">
      <svg class="search-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="7" cy="7" r="4.75" stroke="currentColor" stroke-width="1.3" />
        <path d="M10.75 10.75L14 14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
      </svg>
      <input
        type="text"
        class="search"
        bind:value={query}
        placeholder="Search"
        aria-label="Search comments"
        spellcheck="false"
      />
      {#if query}
        <button class="clear-btn" onclick={() => (query = "")} aria-label="Clear search">×</button>
      {/if}
    </div>
    <Menu bind:open={filterOpen} align="right" minWidth="172px">
      {#snippet trigger()}
        <button
          class="icon-btn"
          class:active={filter !== "unaddressed"}
          data-open={filterOpen || undefined}
          onclick={() => (filterOpen = !filterOpen)}
          aria-label="Filter comments"
          title="Filter comments"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 4.5H13M4.75 8H11.25M6.75 11.5H9.25" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
          </svg>
        </button>
      {/snippet}
      {#each filters as f (f.id)}
        <button
          class="item"
          onclick={() => {
            filter = f.id
            filterOpen = false
          }}
        >
          {@render check(filter === f.id)}
          <span class="label">{f.label}</span>
        </button>
      {/each}
      <div class="divider" aria-hidden="true"></div>
      <button class="item" onclick={() => (prefs.showAddressed = !prefs.showAddressed)}>
        {@render check(prefs.showAddressed)}
        <span class="label">Show addressed pins</span>
      </button>
    </Menu>
  </div>

  <div class="list">
    {#each filtered as { comment, num, where } (comment.id)}
      <button
        class="card"
        class:selected={ui.open === comment.id}
        class:addressed={comment.status === "addressed"}
        onclick={() => select(comment)}
      >
        <div class="card-avatar">
          <Avatar id={comment.author.id} size={24} />
        </div>
        <div class="meta">
          <span class="num">#{num}</span>
          <span class="sep">·</span>
          <span class="where">{where}</span>
        </div>
        <div class="by">
          <span class="author">{comment.author.name}</span>
          <span class="time">{ago(comment.createdAt)}</span>
        </div>
        <div class="body">{comment.body}</div>
        {#if comment.status === "read"}
          <div class="state read">Seen by agent</div>
        {:else if comment.status === "addressed"}
          <div class="state done">Addressed</div>
        {/if}
      </button>
    {:else}
      <div class="empty-list">
        {#if query.trim()}
          No matching comments
        {:else if filter === "unaddressed" && doc.comments.length > 0}
          All comments addressed
        {:else}
          Click or drag anywhere on the canvas to comment.
        {/if}
      </div>
    {/each}
  </div>
</aside>

<style>
  .sidebar {
    position: absolute;
    right: 12px;
    top: 54px;
    bottom: 12px;
    width: 240px;
    z-index: 12;
    display: flex;
    flex-direction: column;
    border-radius: 13px;
    background: var(--surface-floating);
    border: 1px solid var(--border-floating);
    box-shadow: var(--shadow-floating);
    backdrop-filter: blur(14px);
    overflow: hidden;
    user-select: none;
  }
  .head {
    flex: none;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 0 16px;
    border-bottom: 1px solid var(--border-divider);
  }
  .title {
    font-size: 11px;
    font-weight: 550;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-strong);
  }
  .toolbar {
    flex: none;
    height: 40px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    border-bottom: 1px solid var(--border-divider);
  }
  .search-wrap {
    flex: 1;
    min-width: 0;
    height: 24px;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 6px 0 8px;
    border-radius: 6px;
    background: var(--surface-control);
    color: var(--text-3);
  }
  .search-wrap:focus-within {
    background: var(--surface-field);
    outline: 1.5px solid var(--accent-focus);
    outline-offset: -1px;
  }
  .search-icon {
    flex: none;
  }
  .search {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: 11px/16px var(--font);
    outline: none;
  }
  .search::placeholder {
    color: var(--text-placeholder);
  }
  .clear-btn {
    border: 0;
    background: transparent;
    color: var(--text-3);
    font-size: 13px;
    line-height: 1;
    padding: 0 2px;
    cursor: default;
  }
  .clear-btn:hover {
    color: var(--text);
  }
  .icon-btn {
    width: 24px;
    height: 24px;
    flex: none;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-2);
    display: grid;
    place-items: center;
    cursor: default;
    padding: 0;
  }
  .icon-btn:hover,
  .icon-btn[data-open="true"] {
    background: var(--surface-control);
    color: var(--text);
  }
  .icon-btn.active {
    color: var(--accent-indicator);
  }
  .list {
    flex: 1;
    overflow-y: auto;
    padding: 6px 0;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: calc(100% - 16px);
    margin: 2px 8px;
    padding: 10px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    text-align: left;
    cursor: default;
    gap: 2px;
  }
  .card:hover {
    background: var(--surface-menu-hover);
  }
  .card.selected {
    background: var(--accent-wash);
  }
  .card-avatar {
    margin-bottom: 4px;
    display: flex;
    align-items: center;
  }
  .card.addressed .card-avatar {
    filter: grayscale(1);
    opacity: 0.65;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    font-size: 11px;
    line-height: 16px;
    color: var(--text-3);
    min-width: 0;
  }
  .num {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .sep {
    flex: none;
    opacity: 0.6;
  }
  .where {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .by {
    display: flex;
    align-items: baseline;
    gap: 5px;
    width: 100%;
    min-width: 0;
  }
  .author {
    font-size: 11px;
    font-weight: 550;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .time {
    font-size: 11px;
    line-height: 16px;
    color: var(--text-3);
    white-space: nowrap;
    flex: none;
  }
  .body {
    width: 100%;
    font-size: 11px;
    line-height: 16px;
    letter-spacing: 0.005em;
    color: var(--text-2);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .state {
    margin-top: 3px;
    font-size: 11px;
    font-weight: 500;
    line-height: 16px;
  }
  .state.read {
    color: var(--accent-indicator);
  }
  .state.done {
    color: var(--success);
  }
  .empty-list {
    padding: 24px 16px;
    text-align: center;
    font-size: 11px;
    line-height: 16px;
    color: var(--text-3);
  }
</style>
