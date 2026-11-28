/**
 * Prints MCP calls from the log, to read what an agent actually did.
 *   bun eval/log.ts [--db path] [--from id] [--full] [match]
 * match filters on the file id (or anything in the arguments). --from takes the last id before the run started
 * (bun eval/log.ts --last prints it). Defaults to the eval server's database.
 */
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { parseArgs } from "node:util"

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { db: { type: "string" }, from: { type: "string" }, full: { type: "boolean" }, last: { type: "boolean" } },
  allowPositionals: true,
})
const path = values.db ?? join(import.meta.dir, ".data", "agent-canvas.sqlite")
const db = new Database(path, { readonly: true })
if (values.last) {
  console.log((db.query("select max(id) as id from mcp_log").get() as { id: number | null }).id ?? 0)
  process.exit(0)
}
const match = positionals[0]
const rows = db.query("select * from mcp_log where id > ? order by id").all(Number(values.from ?? 0)) as any[]
for (const r of rows) {
  const args = JSON.parse(r.args)
  if (match && !(args.file ?? "").includes(match) && !r.args.includes(match)) continue
  const shown = JSON.stringify(args, (k, v) => (k === "path" && typeof v === "string" ? v.split("/").pop() : v))
  const result = r.result.replace(/\n/g, " ⏎ ")
  const time = new Date(r.ts).toISOString().slice(11, 19)
  console.log(`#${r.id} ${time} ${r.ok ? "ok " : "ERR"} ${r.tool} ${values.full ? shown : shown.slice(0, 600)}\n    → ${values.full ? result : result.slice(0, 300)}`)
}
