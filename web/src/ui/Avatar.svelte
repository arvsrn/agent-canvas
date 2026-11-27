<script lang="ts">
  import { avatarBackground } from "../lib/identity.svelte"

  let { id, size = 24, ring = false }: { id: string; size?: number; ring?: boolean } = $props()
</script>

<span class="avatar" class:ring style:width="{size}px" style:height="{size}px" style:background={avatarBackground(id)}></span>

<style>
  .avatar {
    display: inline-block;
    flex: none;
    border-radius: 50%;
  }
  .ring {
    box-shadow: 0 0 0 2px var(--surface);
  }
</style>
