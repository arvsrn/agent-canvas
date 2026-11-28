import { svelte } from "@sveltejs/vite-plugin-svelte"
import { defineConfig } from "vite"

const target = `http://localhost:${process.env.AGENT_CANVAS_SERVER_PORT ?? 4400}`

export default defineConfig({
  root: import.meta.dirname,
  plugins: [svelte()],
  server: {
    port: Number(process.env.AGENT_CANVAS_WEB_PORT ?? 4401),
    strictPort: true,
    proxy: {
      "/api": target,
      "/assets": target,
      "/thumbs": target,
      "/mcp": target,
      "/ws": { target: target.replace("http", "ws"), ws: true },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
})
