/** Preloaded by bun test: one throwaway data folder for the whole run, so server tests never touch ./data. */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const dir = mkdtempSync(join(tmpdir(), "agent-canvas-test-"))
process.env.AGENT_CANVAS_DATA = dir
process.on("exit", () => rmSync(dir, { recursive: true, force: true }))
