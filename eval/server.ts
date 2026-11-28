/**
 * Runs a separate agent-canvas server for testing, with its own database, so tester canvases stay
 * out of the real one. API and MCP on :4410, data in eval/.data. Delete eval/.data to start over.
 * Restarts when server code changes, so runs always test the current tools.
 * Usage: bun eval/server.ts
 */
import { join } from "node:path"

const port = process.env.AC_EVAL_PORT ?? "4410"
const proc = Bun.spawn(["bun", "--watch", join(import.meta.dir, "..", "server", "index.ts")], {
  env: {
    ...process.env,
    PORT: port,
    AGENT_CANVAS_DATA: join(import.meta.dir, ".data"),
    AGENT_CANVAS_PUBLIC_URL: process.env.AGENT_CANVAS_PUBLIC_URL ?? `http://localhost:${port}`,
  },
  stdout: "inherit",
  stderr: "inherit",
})
process.on("SIGINT", () => proc.kill())
await proc.exited
