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
    <span class="face" title={peer.name}><Avatar id={peer.id} size={18} ring /></span>
  {/each}
  {#if others.length > 4}
    <span class="more">+{others.length - 4}</span>
  {/if}
  <Menu bind:open align="right" minWidth="220px">
    {#snippet trigger()}
      <button
        class="people-btn"
        data-open={open || undefined}
        onclick={() => ((open = !open), (name = me.name))}
        title="{me.name} (you)"
        aria-label="Your name and presence"
      >
        <Avatar id={me.id} size={18} />
        <span class="chevron">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M3.9028 5.76969C4.06683 5.60568 4.33275 5.60568 4.49678 5.76969L6.99979 8.27271L9.50281 5.76969C9.6668 5.60568 9.93271 5.60568 10.0968 5.76969C10.2608 5.93371 10.2608 6.19964 10.0968 6.36366L7.29678 9.16366C7.218 9.24243 7.11118 9.28668 6.99979 9.28668C6.8884 9.28668 6.78157 9.24243 6.7028 9.16366L3.9028 6.36366C3.73878 6.19964 3.73878 5.93371 3.9028 5.76969Z"
              fill="currentColor"
            />
          </svg>
        </span>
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
    <div class="heading sub">Shown on your comments and cursor. No account needed.</div>
  </Menu>
</div>

<style>
  .presence {
    display: flex;
    align-items: center;
  }
  .face {
    display: flex;
    margin-right: -4px;
  }
  .face:last-of-type {
    margin-right: 4px;
  }
  .more {
    font-size: var(--font-size-label);
    color: var(--text-3);
    margin: 0 4px 0 6px;
    font-variant-numeric: tabular-nums;
  }
  .people-btn {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    flex-direction: row;
    align-items: center;
    gap: 2px;
    height: var(--control-height);
    padding: 0 3px 0 3px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--text-3);
    cursor: default;
    user-select: none;
    outline: none;
  }
  .people-btn:hover,
  .people-btn[data-open="true"] {
    background: var(--surface-control);
    color: var(--text-2);
  }
  .chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.1s ease;
  }
  .people-btn[data-open="true"] .chevron {
    transform: rotate(180deg);
  }
  form {
    padding: 2px 6px 2px;
  }
  input {
    width: 100%;
    height: var(--control-height);
    padding: 0 8px;
    border: 1px solid var(--border-control-strong);
    border-radius: var(--control-radius);
    background: var(--surface-field);
    color: var(--text);
    font: var(--font-size-ui)/var(--line-height-ui) var(--font);
    outline: none;
  }
  input:focus {
    border-color: transparent;
    outline: 2px solid var(--accent-focus);
    outline-offset: -1px;
  }
  .sub {
    max-width: 220px;
    line-height: 15px;
    padding-bottom: 4px;
  }
</style>
