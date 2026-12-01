<script lang="ts">
  import Canvas from "./canvas/Canvas.svelte"
  import { fitAll, focus, restore, view } from "./canvas/view.svelte"
  import CommentSidebar from "./comments/CommentSidebar.svelte"
  import { doc } from "./lib/doc.svelte"
  import { me } from "./lib/identity.svelte"
  import { theme } from "./lib/prefs.svelte"
  import { ui } from "./lib/ui.svelte"
  import FileSwitcher from "./ui/FileSwitcher.svelte"
  import Presence from "./ui/Presence.svelte"
  import ZoomMenu from "./ui/ZoomMenu.svelte"

  let path = $state(location.pathname)
  let copied = $state(false)
  let copyTimer: ReturnType<typeof setTimeout> | null = null
  let reviewSent = $state(false)
  let reviewTimer: ReturnType<typeof setTimeout> | null = null
  const unaddressedCount = $derived(doc.comments.filter((c) => c.status !== "addressed").length)
  const fileId = $derived(path.match(/^\/f\/([^/]+)/)?.[1] ? decodeURIComponent(path.match(/^\/f\/([^/]+)/)![1]!) : null)
  const shareToken = $derived(path.match(/^\/s\/([^/]+)/)?.[1] ? decodeURIComponent(path.match(/^\/s\/([^/]+)/)![1]!) : null)

  export function navigate(to: string) {
    history.pushState(null, "", to)
    path = location.pathname
  }

  async function copyLink() {
    if (!doc.file) return
    await navigator.clipboard.writeText(location.href.split("?")[0]!)
    copied = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copied = false), 1200)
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

  <div class="top left">
    {#if shareToken}
      <div class="top-card shared-title">{doc.file?.name ?? "agent-canvas"}</div>
    {:else}
      <FileSwitcher />
    {/if}
  </div>
  <div class="top right">
    <div class="top-card">
      <Presence />
      <ZoomMenu />
      {#if doc.file}
        <button
          class="comments-btn"
          data-open={ui.commentsOpen || undefined}
          onclick={() => (ui.commentsOpen = !ui.commentsOpen)}
          aria-label="Toggle comments sidebar"
          title="Comments"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M8 2.25C4.55 2.25 2 4.65 2 7.75C2 9.1 2.52 10.33 3.38 11.27L2.5 13.75L5.22 12.78C6.06 13.09 7 13.25 8 13.25C11.45 13.25 14 10.85 14 7.75C14 4.65 11.45 2.25 8 2.25Z"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
          </svg>
          {#if unaddressedCount > 0}
            <span class="comments-count">{unaddressedCount}</span>
          {/if}
        </button>
        <button class="copy-btn" onclick={copyLink}>{copied ? "Copied" : "Copy link"}</button>
      {/if}
    </div>
  </div>

  {#if doc.status === "ready" && ui.commentsOpen}
    <CommentSidebar />
  {/if}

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
        <p>Pick another one from the menu at the top left.</p>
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
      <button class="copy-btn" onclick={finishReview} disabled={reviewSent}>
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
  .top {
    position: absolute;
    top: 12px;
    display: flex;
    gap: 8px;
    align-items: center;
    z-index: 10;
  }
  .left {
    left: 12px;
  }
  .right {
    right: 12px;
  }
  .top-card {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    height: 34px;
    padding: 4px 5px;
    border-radius: var(--floating-radius);
  }
  .top-card::before {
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
  .copy-btn {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    margin-left: 2px;
    height: var(--control-height);
    padding: 2px 8px;
    border: 1px solid var(--border-control-strong);
    border-radius: var(--control-radius);
    background: var(--surface-control-raised-strong);
    box-shadow: var(--shadow-raised);
    color: var(--text);
    font-family: inherit;
    font-size: var(--font-size-ui);
    font-weight: 450;
    line-height: 20px;
    letter-spacing: 0.005em;
    cursor: default;
    user-select: none;
    outline: none;
    white-space: nowrap;
  }
  .copy-btn:hover {
    background: var(--surface-control-raised-hover);
  }
  .copy-btn:active {
    scale: 0.995;
  }
  .comments-btn {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: var(--control-height);
    padding: 0 7px;
    border: 0;
    border-radius: var(--control-radius);
    background: transparent;
    color: var(--text-2);
    font-size: var(--font-size-ui);
    cursor: default;
    user-select: none;
    outline: none;
  }
  .comments-btn:hover,
  .comments-btn[data-open="true"] {
    background: var(--surface-control);
    color: var(--text);
  }
  .comments-count {
    font-size: var(--font-size-label);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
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
    bottom: 16px;
    transform: translateX(-50%);
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--surface-floating);
    border: 1px solid var(--border-floating);
    box-shadow: var(--shadow-floating);
    backdrop-filter: blur(14px);
    font-size: var(--font-size-ui);
    color: var(--text-2);
  }
  .watch-toast {
    position: absolute;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 4px 5px 4px 12px;
    border-radius: var(--floating-radius);
    background: var(--surface-floating);
    border: 1px solid var(--border-floating);
    box-shadow: var(--shadow-floating);
    backdrop-filter: blur(14px);
    font-size: var(--font-size-ui);
    color: var(--text);
  }
  .watch-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--success);
    flex: none;
  }
  .watch-label {
    color: var(--text-2);
    white-space: nowrap;
  }
  .shared-title {
    padding: 0 12px;
    font-size: var(--font-size-ui);
    font-weight: 500;
    color: var(--text-strong);
    white-space: nowrap;
  }
</style>
