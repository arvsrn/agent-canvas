<script lang="ts">
  import Canvas from "./canvas/Canvas.svelte"
  import { fitAll, focus, restore, view } from "./canvas/view.svelte"
  import { doc } from "./lib/doc.svelte"
  import { me } from "./lib/identity.svelte"
  import { theme } from "./lib/prefs.svelte"
  import { ui } from "./lib/ui.svelte"
  import FileSwitcher from "./ui/FileSwitcher.svelte"

  let path = $state(location.pathname)
  let reviewSent = $state(false)
  let reviewTimer: ReturnType<typeof setTimeout> | null = null
  const unaddressedCount = $derived(doc.comments.filter((c) => c.status !== "addressed").length)
  const fileId = $derived(path.match(/^\/f\/([^/]+)/)?.[1] ? decodeURIComponent(path.match(/^\/f\/([^/]+)/)![1]!) : null)
  const shareToken = $derived(path.match(/^\/s\/([^/]+)/)?.[1] ? decodeURIComponent(path.match(/^\/s\/([^/]+)/)![1]!) : null)

  export function navigate(to: string) {
    history.pushState(null, "", to)
    path = location.pathname
  }

  function finishReview() {
    doc.finishReview()
    reviewSent = true
    if (reviewTimer) clearTimeout(reviewTimer)
    reviewTimer = setTimeout(() => (reviewSent = false), 1500)
  }

  $effect(() => {
    const onPop = () => (path = location.pathname)
    window.addEventListener("popstate", onPop)
    window.addEventListener("agent-canvas:navigate", ((e: CustomEvent<string>) => navigate(e.detail)) as EventListener)
    return () => window.removeEventListener("popstate", onPop)
  })

  $effect(() => {
    ui.draft = null
    ui.open = null
    doc.open(fileId, shareToken)
  })

  // At "/", go to the most recently changed file once the list arrives.
  $effect(() => {
    if (!fileId && !shareToken && doc.files.length) navigate(`/f/${encodeURIComponent(doc.files[0]!.id)}`)
  })

  // Place the camera once per loaded file: ?image= or ?section= (or the older ?focus=), the saved camera, or fit everything.
  let placedFor = ""
  $effect(() => {
    void doc.loaded
    if (doc.status !== "ready" || !doc.file || placedFor === doc.file.id || !view.width || !view.height) return
    placedFor = doc.file.id
    const params = new URLSearchParams(location.search)
    const image = params.get("image")
    const section = params.get("section")
    const legacy = params.get("focus")
    requestAnimationFrame(() => {
      const placed = image ? focus(image, "image") : section ? focus(section, "section") : legacy ? focus(legacy) : false
      if (placed) {
        history.replaceState(null, "", location.pathname)
        return
      }
      if (!restore(doc.file!.id)) fitAll()
    })
  })

  $effect(() => {
    document.documentElement.dataset.theme = theme.dark ? "dark" : "light"
  })

  $effect(() => {
    document.title = doc.file ? `${doc.file.name} · agent-canvas` : "agent-canvas"
  })

  $effect(() => {
    doc.rename(me.name)
  })
</script>

<main>
  <Canvas />

  <div class="bottom-center">
    {#if shareToken}
      <div class="shared-pill">
        <span class="shared-inner">
          <svg class="page-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3.5 2.5V13.5H12.5V6.5L6.5 2.5H3.5ZM6.5 2.5L8.5 8.5L12.5 6.5"
              stroke="currentColor"
              stroke-width="1"
              stroke-linejoin="round"
            />
          </svg>
          <span class="shared-name">{doc.file?.name ?? "agent-canvas"}</span>
        </span>
      </div>
    {:else}
      <FileSwitcher />
    {/if}
  </div>

  {#if doc.status === "missing" || (!fileId && !shareToken && doc.status !== "connecting" && !doc.files.length)}
    <div class="empty">
      {#if shareToken}
        <h1>This share link isn't active</h1>
        <p>The canvas may have been unshared or removed.</p>
      {:else if !doc.files.length}
        <h1>No canvases yet</h1>
        <p>Ask an agent to make one. Add the MCP server at <code>{location.origin}/mcp</code>.</p>
      {:else}
        <h1>This canvas doesn't exist</h1>
        <p>Pick another one from the menu at the bottom.</p>
      {/if}
    </div>
  {:else if doc.status === "ready" && doc.images.size === 0 && doc.sections.size === 0}
    <div class="empty">
      <h1>{doc.file?.name}</h1>
      <p>Nothing here yet. Images an agent adds will show up live.</p>
    </div>
  {/if}

  {#if doc.status === "offline"}
    <div class="offline">Reconnecting…</div>
  {:else if doc.status === "ready" && doc.watchers > 0}
    <div class="watch-toast">
      <span class="watch-dot" aria-hidden="true"></span>
      <span class="watch-label">
        {#if reviewSent}
          Sent to agent
        {:else if unaddressedCount > 0}
          {unaddressedCount} comment{unaddressedCount === 1 ? "" : "s"} ready
        {:else}
          Agent is watching
        {/if}
      </span>
      <button class="review-btn" onclick={finishReview} disabled={reviewSent}>
        {reviewSent ? "Sent" : "Done reviewing"}
      </button>
    </div>
  {/if}
</main>

<style>
  main {
    position: fixed;
    inset: 0;
  }
  .bottom-center {
    position: absolute;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    z-index: 10;
  }
  .shared-pill {
    display: flex;
    align-items: center;
    padding: 4px;
    border-radius: 12px;
    background: var(--surface-floating);
    box-shadow: var(--shadow-elevated);
  }
  .shared-inner {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 4px 10px 4px 6px;
    font-size: 13px;
    font-weight: 450;
    line-height: 20px;
    color: var(--text);
    white-space: nowrap;
  }
  .page-icon {
    flex: none;
    color: var(--text-3);
  }
  .shared-name {
    max-width: min(260px, calc(100vw - 80px));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    text-align: center;
    pointer-events: none;
    color: var(--text-2);
  }
  .empty h1 {
    margin: 0 0 6px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .empty p {
    margin: 0;
    font-size: 13px;
  }
  code {
    font: 12px ui-monospace, monospace;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--fill-1);
  }
  .offline {
    position: absolute;
    left: 50%;
    top: 16px;
    transform: translateX(-50%);
    z-index: 10;
    padding: 6px 12px;
    border-radius: 12px;
    background: var(--surface-floating);
    box-shadow: var(--shadow-elevated);
    font-size: 12px;
    font-weight: 450;
    color: var(--text-2);
  }
  .watch-toast {
    position: absolute;
    left: 50%;
    top: 16px;
    transform: translateX(-50%);
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 4px 4px 4px 12px;
    border-radius: 12px;
    background: var(--surface-floating);
    box-shadow: var(--shadow-elevated);
    font-size: 12px;
    font-weight: 450;
    color: var(--text);
  }
  .watch-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--status-addressed);
    flex: none;
  }
  .watch-label {
    color: var(--text-2);
    white-space: nowrap;
  }
  .review-btn {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    height: 28px;
    padding: 4px 10px;
    border: 0;
    border-radius: 8px;
    background: var(--surface-menu-hover);
    color: var(--text);
    font-family: inherit;
    font-size: 12px;
    font-weight: 450;
    line-height: 20px;
    cursor: default;
    user-select: none;
    outline: none;
    white-space: nowrap;
  }
  .review-btn:hover:not(:disabled) {
    background: var(--surface-action-hover);
  }
  .review-btn:disabled {
    opacity: 0.6;
  }
</style>