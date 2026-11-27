<script lang="ts">
  import { doc } from "../lib/doc.svelte"
  import { me, setName } from "../lib/identity.svelte"
  import Avatar from "./Avatar.svelte"
  import Menu from "./Menu.svelte"

  let open = $state(false)
  let name = $state(me.name)
  const others = $derived(doc.peers.filter((p) => p.id !== me.id))

  function save() {
    setName(name)
    name = me.name
  }
</script>

<div class="presence">
  {#each others.slice(0, 4) as peer (peer.id)}
    <span class="face" title={peer.name}><Avatar id={peer.id} size={26} ring /></span>
  {/each}
  {#if others.length > 4}
    <span class="more">+{others.length - 4}</span>
  {/if}
  <Menu bind:open align="right">
    {#snippet trigger()}
      <button class="me" onclick={() => ((open = !open), (name = me.name))} title="{me.name} (you)">
        <Avatar id={me.id} size={26} />
      </button>
    {/snippet}
    <div class="heading">Your name</div>
    <form
      onsubmit={(e) => {
        e.preventDefault()
        save()
        open = false
      }}
    >
      <input bind:value={name} onblur={save} maxlength="48" spellcheck="false" />
    </form>
    <div class="heading hint">Shown on your comments and cursor. No account needed.</div>
  </Menu>
</div>

<style>
  .presence {
    display: flex;
    align-items: center;
    height: 36px;
    padding: 0 5px;
    border-radius: 10px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
  }
  .face {
    display: flex;
    margin-right: -6px;
  }
  .face:last-of-type {
    margin-right: 6px;
  }
  .more {
    font-size: 11px;
    color: var(--text-2);
    margin: 0 8px 0 10px;
  }
  .me {
    display: flex;
    padding: 0;
    border: none;
    background: none;
    border-radius: 50%;
    cursor: default;
  }
  form {
    padding: 4px 6px 2px;
  }
  input {
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font: 12px var(--font);
    outline: none;
  }
  input:focus {
    border-color: var(--accent);
  }
  .hint {
    max-width: 220px;
    line-height: 15px;
    padding-bottom: 4px;
  }
</style>
