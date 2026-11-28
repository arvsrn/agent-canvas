<script lang="ts">
  import Canvas from "./canvas/Canvas.svelte"
  import { fitAll, focus, restore, view } from "./canvas/view.svelte"
  import { doc } from "./lib/doc.svelte"
  import { me } from "./lib/identity.svelte"
  import { theme } from "./lib/prefs.svelte"
  import { ui } from "./lib/ui.svelte"
  import FileSwitcher from "./ui/FileSwitcher.svelte"
  import Presence from "./ui/Presence.svelte"
  import ZoomMenu from "./ui/ZoomMenu.svelte"

  let path = $state(location.pathname)
  const fileId = $derived(path.match(/^\/f\/([^/]+)/)?.[1] ? decodeURIComponent(path.match(/^\/f\/([^/]+)/)![1]!) : null)

  export function navigate(to: string) {
    history.pushState(null, "", to)
    path = location.pathname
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
    doc.open(fileId)
  })

  // At "/", go to the most recently changed file once the list arrives.
  $effect(() => {
    if (!fileId && doc.files.length) navigate(`/f/${encodeURIComponent(doc.files[0]!.id)}`)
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
    <FileSwitcher />
  </div>
  <div class="top right">
    <Presence />
    <ZoomMenu />
  </div>

  {#if doc.status === "missing" || (!fileId && doc.status !== "connecting" && !doc.files.length)}
    <div class="empty">
      {#if !doc.files.length}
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
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    font-size: 12px;
    color: var(--text-2);
  }
</style>
