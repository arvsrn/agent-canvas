#!/usr/bin/env bun
/**
 * agent-canvas: set up and run the canvas server in the background.
 *
 *   agent-canvas setup        install deps, build, start the background service, connect OpenCode
 *   agent-canvas start|stop|restart|status|open [file]|logs [-f]|url|update|uninstall
 *   agent-canvas call <tool> ['{"json":"args"}']   use an MCP tool from the shell
 *   agent-canvas tools        list the MCP tools
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir, platform, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

const REPO = resolve(import.meta.dir, "..")
const HOME = resolve(process.env.AGENT_CANVAS_HOME ?? join(homedir(), ".agent-canvas"))
const DATA = join(HOME, "data")
const LOG = join(HOME, "server.log")
const PIDFILE = join(HOME, "server.pid")
const PORT = Number(process.env.AGENT_CANVAS_PORT ?? 4747)
const URL_BASE = `http://localhost:${PORT}`
const MCP_URL = `${URL_BASE}/mcp`
const LABEL = "dev.agent-canvas"
const PLIST = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`)
const UNIT = join(homedir(), ".config", "systemd", "user", "agent-canvas.service")
const BUN = process.execPath
const SERVER_ENV = { PORT: String(PORT), AGENT_CANVAS_DATA: DATA, AGENT_CANVAS_PUBLIC_URL: URL_BASE, NODE_ENV: "production" }
const SERVER_ARGS = ["--smol", join(REPO, "server", "index.ts")]

const mac = platform() === "darwin"
const linux = platform() === "linux" && spawnSync("systemctl", ["--user", "--version"]).status === 0
const uid = process.getuid?.() ?? 0

const say = (s = "") => console.log(s)
const fail = (s: string): never => {
  console.error(s)
  process.exit(1)
}
const run = (cmd: string, args: string[], opts: { cwd?: string; quiet?: boolean } = {}) =>
  spawnSync(cmd, args, { cwd: opts.cwd ?? REPO, stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8" })

async function health(): Promise<{ ok: boolean; pid: number; uptime: number; rssMB: number; name?: string } | null> {
  try {
    const res = await fetch(`${URL_BASE}/api/health`, { signal: AbortSignal.timeout(1500) })
    const body = (await res.json()) as any
    return body?.name === "agent-canvas" ? body : null
  } catch {
    return null
  }
}

async function waitHealthy(ms = 15000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await health()) return true
    await Bun.sleep(250)
  }
  return false
}

function rotateLog() {
  mkdirSync(HOME, { recursive: true })
  if (existsSync(LOG) && statSync(LOG).size > 5_000_000) renameSync(LOG, `${LOG}.1`)
}

// ---------- the background service ----------

function serviceKind(): "launchd" | "systemd" | "process" {
  if (mac) return "launchd"
  if (linux) return "systemd"
  return "process"
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function writePlist() {
  const env = Object.entries(SERVER_ENV)
    .map(([k, v]) => `      <key>${k}</key><string>${esc(v)}</string>`)
    .join("\n")
  const args = [BUN, ...SERVER_ARGS].map((a) => `      <string>${esc(a)}</string>`).join("\n")
  mkdirSync(dirname(PLIST), { recursive: true })
  writeFileSync(
    PLIST,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key><string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
${args}
    </array>
    <key>EnvironmentVariables</key>
    <dict>
${env}
    </dict>
    <key>WorkingDirectory</key><string>${esc(REPO)}</string>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><true/>
    <key>ThrottleInterval</key><integer>10</integer>
    <key>Nice</key><integer>5</integer>
    <key>StandardOutPath</key><string>${esc(LOG)}</string>
    <key>StandardErrorPath</key><string>${esc(LOG)}</string>
  </dict>
</plist>
`,
  )
}

function writeUnit() {
  mkdirSync(dirname(UNIT), { recursive: true })
  const env = Object.entries(SERVER_ENV)
    .map(([k, v]) => `Environment=${k}=${v}`)
    .join("\n")
  writeFileSync(
    UNIT,
    `[Unit]
Description=agent-canvas server

[Service]
ExecStart=${[BUN, ...SERVER_ARGS].join(" ")}
WorkingDirectory=${REPO}
${env}
Restart=on-failure
RestartSec=5
Nice=5
StandardOutput=append:${LOG}
StandardError=append:${LOG}

[Install]
WantedBy=default.target
`,
  )
}

const launchd = (...args: string[]) => run("launchctl", args, { quiet: true })
const loaded = () => launchd("print", `gui/${uid}/${LABEL}`).status === 0

function installService() {
  rotateLog()
  const kind = serviceKind()
  if (kind === "launchd") {
    writePlist()
    if (loaded()) launchd("bootout", `gui/${uid}/${LABEL}`)
    const r = launchd("bootstrap", `gui/${uid}`, PLIST)
    if (r.status !== 0) fail(`launchctl bootstrap failed: ${r.stderr || r.stdout}`)
  } else if (kind === "systemd") {
    writeUnit()
    run("systemctl", ["--user", "daemon-reload"])
    run("systemctl", ["--user", "enable", "--now", "agent-canvas.service"])
  }
  return kind
}

function serviceInstalled() {
  if (serviceKind() === "launchd") return existsSync(PLIST)
  if (serviceKind() === "systemd") return existsSync(UNIT)
  return false
}

async function start() {
  if (await health()) return say(`agent-canvas is already running at ${URL_BASE}`)
  ensureBuilt()
  rotateLog()
  const kind = serviceKind()
  if (kind === "launchd") {
    if (!existsSync(PLIST)) writePlist()
    if (!loaded()) launchd("bootstrap", `gui/${uid}`, PLIST)
    else launchd("kickstart", `gui/${uid}/${LABEL}`)
  } else if (kind === "systemd") {
    if (!existsSync(UNIT)) installService()
    else run("systemctl", ["--user", "start", "agent-canvas.service"])
  } else {
    const out = Bun.file(LOG).writer()
    out.end()
    const child = spawn(BUN, SERVER_ARGS, { cwd: REPO, env: { ...process.env, ...SERVER_ENV }, detached: true, stdio: ["ignore", "ignore", "ignore"] })
    writeFileSync(PIDFILE, String(child.pid))
    child.unref()
  }
  if (!(await waitHealthy())) fail(`agent-canvas didn't come up on port ${PORT}. Check the log: agent-canvas logs`)
  say(`agent-canvas is running at ${URL_BASE}`)
}

async function stop() {
  const kind = serviceKind()
  if (kind === "launchd") {
    if (loaded()) launchd("bootout", `gui/${uid}/${LABEL}`)
  } else if (kind === "systemd") run("systemctl", ["--user", "stop", "agent-canvas.service"])
  else if (existsSync(PIDFILE)) {
    try {
      process.kill(Number(readFileSync(PIDFILE, "utf8")))
    } catch {}
    rmSync(PIDFILE, { force: true })
  }
  for (let i = 0; i < 20 && (await health()); i++) await Bun.sleep(150)
  say((await health()) ? `Something else is still answering on port ${PORT}.` : "agent-canvas stopped.")
  if (kind === "launchd") say("It starts again at your next login. To stop that too: agent-canvas uninstall")
}

async function restart() {
  ensureBuilt()
  const kind = serviceKind()
  if (kind === "launchd" && loaded()) launchd("kickstart", "-k", `gui/${uid}/${LABEL}`)
  else if (kind === "systemd") run("systemctl", ["--user", "restart", "agent-canvas.service"])
  else {
    await stop()
    return start()
  }
  await Bun.sleep(500)
  if (!(await waitHealthy())) fail("agent-canvas didn't come back up. Check: agent-canvas logs")
  say(`agent-canvas restarted at ${URL_BASE}`)
}

async function status() {
  const h = await health()
  say(h ? `running   ${URL_BASE}  (pid ${h.pid}, up ${h.uptime}s, ${h.rssMB} MB)` : `stopped   (nothing on port ${PORT})`)
  say(`service   ${serviceInstalled() ? `${serviceKind()}, starts at login` : "not installed (run: agent-canvas setup)"}`)
  say(`mcp       ${MCP_URL}`)
  say(`data      ${DATA}`)
  say(`log       ${LOG}`)
  if (!h) process.exitCode = 1
}

function ensureBuilt() {
  if (!existsSync(join(REPO, "node_modules"))) run("bun", ["install"])
  if (!existsSync(join(REPO, "web", "dist", "index.html"))) build()
}

function build() {
  say("Building the web app…")
  const r = run("bun", ["run", "build"], { quiet: true })
  if (r.status !== 0) fail(r.stdout + r.stderr)
}

// ---------- connecting agents ----------

function linkSkill(dir: string) {
  const target = join(dir, "agent-canvas")
  mkdirSync(dir, { recursive: true })
  try {
    if (lstatSync(target)) unlinkSync(target)
  } catch {}
  symlinkSync(join(REPO, "skill", "agent-canvas"), target)
  return target
}

/** Adds the MCP server to OpenCode's global config, keeping everything else in it. */
function connectOpenCode(): string {
  const dir = join(homedir(), ".config", "opencode")
  const file = ["opencode.json", "opencode.jsonc"].map((f) => join(dir, f)).find(existsSync) ?? join(dir, "opencode.json")
  let config: any = { $schema: "https://opencode.ai/config.json" }
  if (existsSync(file)) {
    try {
      config = JSON.parse(readFileSync(file, "utf8"))
    } catch {
      return `Couldn't edit ${file} (it has comments or isn't plain JSON). Add this to its "mcp" section yourself:\n  "agent-canvas": { "type": "remote", "url": "${MCP_URL}" }`
    }
  }
  config.mcp ??= {}
  const before = JSON.stringify(config.mcp["agent-canvas"])
  config.mcp["agent-canvas"] = { type: "remote", url: MCP_URL }
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n")
  const skill = linkSkill(join(dir, "skills"))
  return `OpenCode: ${before === JSON.stringify(config.mcp["agent-canvas"]) ? "already connected" : "added the MCP server"} in ${file}, skill linked at ${skill}`
}

function connectClaude(): string | null {
  const dir = join(homedir(), ".claude")
  if (!existsSync(dir)) return null
  const skill = linkSkill(join(dir, "skills"))
  return `Claude Code: skill linked at ${skill}`
}

function migrateRepoData() {
  const old = join(REPO, "data", "agent-canvas.sqlite")
  if (existsSync(join(DATA, "agent-canvas.sqlite")) || !existsSync(old)) return
  say(`Copying existing canvases from ${join(REPO, "data")} to ${DATA}…`)
  mkdirSync(DATA, { recursive: true })
  const r = run("sqlite3", [old, `VACUUM INTO '${join(DATA, "agent-canvas.sqlite").replace(/'/g, "''")}'`], { quiet: true })
  if (r.status !== 0) fail(`Couldn't copy the database: ${r.stderr}`)
  run("cp", ["-R", join(REPO, "data", "assets"), join(DATA, "assets")])
}

async function setup() {
  say("Installing dependencies…")
  if (run("bun", ["install"], { quiet: true }).status !== 0) fail("bun install failed")
  build()
  say("Adding the agent-canvas command…")
  run("bun", ["link"], { quiet: true })
  mkdirSync(DATA, { recursive: true })
  migrateRepoData()
  if (await health()) await stop()
  const kind = installService()
  if (kind === "process") await start()
  else if (!(await waitHealthy())) fail(`The service didn't come up on port ${PORT}. Check: ${LOG}`)
  say(`Server running at ${URL_BASE} (${kind === "process" ? "background process; run agent-canvas start after a reboot" : `${kind} service, starts at login`})`)
  say("")
  say(connectOpenCode())
  const claude = connectClaude()
  if (claude) say(claude)
  say("")
  say("Other MCP clients:")
  say(`  Claude Code   claude mcp add --transport http agent-canvas ${MCP_URL}`)
  say(`  Cursor        { "mcpServers": { "agent-canvas": { "url": "${MCP_URL}" } } } in ~/.cursor/mcp.json`)
  say(`  Anything else streamable HTTP MCP at ${MCP_URL}`)
  say("")
  say(`Done. Open ${URL_BASE} or ask an agent to "put these on agent-canvas". Restart open agent sessions to pick up the tools.`)
  if (!Bun.which("agent-canvas")) say(`Note: ${join(homedir(), ".bun", "bin")} isn't on your PATH, so the agent-canvas command isn't found. Add it to your shell profile.`)
}

async function uninstall() {
  await stop()
  if (serviceKind() === "launchd") rmSync(PLIST, { force: true })
  if (serviceKind() === "systemd") {
    run("systemctl", ["--user", "disable", "agent-canvas.service"], { quiet: true })
    rmSync(UNIT, { force: true })
  }
  say(`Removed the background service. Your canvases are still in ${DATA}, and the MCP entry and skill links are untouched.`)
}

// ---------- using the tools from the shell ----------

async function rpc(method: string, params: unknown) {
  if (!(await health())) fail(`agent-canvas isn't running. Start it with: agent-canvas start`)
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
  const body = (await res.json()) as any
  if (body.error) fail(body.error.message ?? JSON.stringify(body.error))
  return body.result
}

async function call(tool: string | undefined, json: string | undefined) {
  if (!tool) fail("Usage: agent-canvas call <tool> '{\"file\":\"…\"}'   (agent-canvas tools lists them)")
  let args = {}
  if (json) {
    try {
      args = JSON.parse(json)
    } catch {
      fail("The arguments must be a JSON object, e.g. '{\"file\":\"desktop-audit\"}'")
    }
  }
  const result = await rpc("tools/call", { name: tool, arguments: args })
  let n = 0
  for (const part of result.content ?? []) {
    if (part.type === "text") say(part.text)
    else if (part.type === "image") {
      const path = join(tmpdir(), `agent-canvas-${tool}-${Date.now()}-${n++}.png`)
      writeFileSync(path, Buffer.from(part.data, "base64"))
      say(`[image saved to ${path}]`)
    }
  }
  if (result.isError) process.exitCode = 1
}

async function listTools() {
  const { tools } = await rpc("tools/list", {})
  for (const t of tools) {
    const props = Object.entries(t.inputSchema?.properties ?? {}).map(([k]) => ((t.inputSchema.required ?? []).includes(k) ? k : `${k}?`))
    say(`${t.name}(${props.join(", ")})`)
    say(`  ${String(t.description).split("\n")[0]}`)
  }
}

async function watch(file: string | undefined, asJson: boolean) {
  if (!file) return fail("Usage: agent-canvas watch <file> [--json]")
  if (!(await health())) return fail("agent-canvas isn't running. Start it with: agent-canvas start")
  const res = await fetch(`${URL_BASE}/api/files/${encodeURIComponent(file)}/watch`, {
    headers: { accept: "text/event-stream" },
  })
  if (!res.ok || !res.body) return fail(`Could not watch "${file}": ${await res.text()}`)
  console.error(`Watching ${file}… waiting for "Done reviewing" on the canvas (${URL_BASE}/f/${encodeURIComponent(file)})`)
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ""
  let event = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, "")
      buf = buf.slice(idx + 1)
      if (line.startsWith("event:")) event = line.slice(6).trim()
      else if (line.startsWith("data:") && event === "review.done") {
        const raw = line.slice(5).trim()
        await reader.cancel().catch(() => {})
        if (asJson) {
          say(raw)
        } else {
          const data = JSON.parse(raw) as {
            file: string
            by: string | null
            comments: { id: string; status: string; author: { name: string }; body: string; anchor: { image: string | null } }[]
          }
          say(`Review done on ${data.file}${data.by ? ` by ${data.by}` : ""} — ${data.comments.length} unaddressed comment${data.comments.length === 1 ? "" : "s"}:`)
          for (const c of data.comments) {
            say(`  [${c.id}] (${c.status}) ${c.author.name}${c.anchor.image ? ` on ${c.anchor.image}` : ""}: ${c.body}`)
          }
        }
        process.exit(0)
      } else if (line === "") event = ""
    }
  }
}

function detectShareOrigin(): string | null {
  const configured = process.env.AGENT_CANVAS_SHARE_URL?.replace(/\/+$/, "")
  if (configured) return configured
  try {
    const r = run("tailscale", ["status", "--json"], { quiet: true })
    if (r.status === 0 && r.stdout) {
      const status = JSON.parse(r.stdout) as { Self?: { DNSName?: string } }
      const dns = status.Self?.DNSName?.replace(/\.$/, "")
      if (dns) return `https://${dns}`
    }
  } catch {}
  return null
}

async function share(file: string | undefined, opts: { revoke: boolean; rotate: boolean }) {
  if (!file) return fail("Usage: agent-canvas share <file> [--rotate | --revoke]")
  if (!(await health())) return fail("agent-canvas isn't running. Start it with: agent-canvas start")
  const endpoint = `${URL_BASE}/api/files/${encodeURIComponent(file)}/share`
  if (opts.revoke) {
    const res = await fetch(endpoint, { method: "DELETE" })
    if (!res.ok) return fail(`Could not revoke share link for "${file}": ${await res.text()}`)
    say(`Revoked share link for ${file}.`)
    return
  }
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rotate: opts.rotate }),
  })
  if (!res.ok) return fail(`Could not share "${file}": ${await res.text()}`)
  const data = (await res.json()) as { token: string; path: string }
  const origin = detectShareOrigin()
  if (origin) {
    say(`${origin}${data.path}`)
  } else {
    say(`${URL_BASE}${data.path}`)
    say("Tip: expose port " + PORT + " with Tailscale Funnel (tailscale funnel --bg " + PORT + ") or cloudflared, and set AGENT_CANVAS_SHARE_URL.")
  }
}

// ---------- main ----------

const [command = "help", ...rest] = process.argv.slice(2)
switch (command) {
  case "setup":
  case "install":
    await setup()
    break
  case "start":
    await start()
    break
  case "stop":
    await stop()
    break
  case "restart":
    await restart()
    break
  case "status":
    await status()
    break
  case "url":
    say(URL_BASE)
    break
  case "open": {
    if (!(await health())) await start()
    const url = rest[0] ? `${URL_BASE}/f/${encodeURIComponent(rest[0])}` : URL_BASE
    run(mac ? "open" : "xdg-open", [url], { quiet: true })
    say(url)
    break
  }
  case "logs":
    if (rest.includes("-f")) spawnSync("tail", ["-n", "50", "-f", LOG], { stdio: "inherit" })
    else spawnSync("tail", ["-n", "50", LOG], { stdio: "inherit" })
    break
  case "update":
    if (run("bun", ["install"], { quiet: true }).status !== 0) fail("bun install failed")
    build()
    if (await health()) await restart()
    else say("Built. Start it with: agent-canvas start")
    break
  case "uninstall":
    await uninstall()
    break
  case "call":
    await call(rest[0], rest[1])
    break
  case "tools":
    await listTools()
    break
  case "watch":
    await watch(rest.find((a) => !a.startsWith("-")), rest.includes("--json"))
    break
  case "share":
    await share(rest.find((a) => !a.startsWith("-")), { revoke: rest.includes("--revoke"), rotate: rest.includes("--rotate") })
    break
  case "gc": {
    if (!(await health())) fail("agent-canvas isn't running. Start it with: agent-canvas start")
    const dryRun = rest.includes("--dry-run")
    const res = await fetch(`${URL_BASE}/api/gc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ minAgeMs: 0, dryRun }),
    })
    const out = (await res.json()) as { assets: number; files: number; bytes: number }
    const mb = (out.bytes / 1e6).toFixed(2)
    say(`${dryRun ? "Would remove" : "Removed"} ${out.assets} unused asset${out.assets === 1 ? "" : "s"} (${out.files} file${out.files === 1 ? "" : "s"}, ${mb} MB).`)
    break
  }
  default:
    say(`agent-canvas: a shared canvas where agents put images and people comment on them

  setup               install, build, run in the background and connect OpenCode (safe to re-run)
  start | stop | restart | status
  open [file]         open the canvas (or one file) in the browser
  logs [-f]           show the server log
  url                 print the server address (${URL_BASE})
  update              rebuild after pulling changes, then restart
  gc [--dry-run]      remove unused image files no longer referenced by any canvas
  uninstall           remove the background service (keeps your canvases)
  tools               list the MCP tools
  call <tool> [json]  use an MCP tool from the shell, e.g. agent-canvas call list_files
  watch <file>        wait until the person clicks "Done reviewing" on a file, then print comments
  share <file>        create (or --rotate / --revoke) a share link for one file

Data: ${DATA}   Port: ${PORT} (AGENT_CANVAS_PORT)   Home: ${HOME} (AGENT_CANVAS_HOME)`)
}
