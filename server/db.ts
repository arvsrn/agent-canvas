import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

export const DATA_DIR = resolve(process.env.AGENT_CANVAS_DATA ?? join(import.meta.dir, "..", "data"))
export const ASSET_DIR = join(DATA_DIR, "assets")
mkdirSync(ASSET_DIR, { recursive: true })

export const db = new Database(join(DATA_DIR, "agent-canvas.sqlite"), { create: true })
db.exec("PRAGMA journal_mode = WAL")
// Safe with WAL and far fewer disk syncs; wait briefly instead of failing when the eval or dev server holds a lock.
db.exec("PRAGMA synchronous = NORMAL")
db.exec("PRAGMA busy_timeout = 2000")
db.exec("PRAGMA foreign_keys = ON")

db.exec(`
create table if not exists files (
  id text primary key,
  name text not null,
  created_at integer not null,
  updated_at integer not null
);
create table if not exists sections (
  file text not null references files(id) on delete cascade,
  id text not null,
  title text not null,
  x real not null,
  y real not null,
  place text,
  columns integer not null,
  gap real not null,
  created_at integer not null,
  updated_at integer not null,
  primary key (file, id)
);
create table if not exists images (
  file text not null references files(id) on delete cascade,
  id text not null,
  section text,
  ord real not null,
  x real not null,
  y real not null,
  title text not null,
  description text not null default '',
  tags text not null default '[]',
  source text not null default '',
  asset text not null,
  width integer not null,
  height integer not null,
  scale real not null default 1,
  display_width real,
  created_at integer not null,
  updated_at integer not null,
  primary key (file, id)
);
create table if not exists comments (
  file text not null references files(id) on delete cascade,
  id text not null,
  anchor text not null,
  body text not null,
  author_id text not null,
  author_name text not null,
  status text not null default 'open',
  created_at integer not null,
  updated_at integer not null,
  primary key (file, id)
);
create table if not exists assets (
  hash text primary key,
  width integer not null,
  height integer not null,
  mime text not null,
  scale real not null default 1,
  bytes integer not null,
  created_at integer not null
);
create table if not exists mcp_log (
  id integer primary key autoincrement,
  ts integer not null,
  tool text not null,
  args text not null,
  ok integer not null,
  result text not null,
  ms integer not null
);
`)

// Migrations for databases created before a column changed.
const columns = (table: string) => (db.query(`pragma table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
if (columns("sections").includes("cell_width")) db.exec("alter table sections drop column cell_width")
if (!columns("assets").includes("scale")) db.exec("alter table assets add column scale real not null default 1")
if (!columns("files").includes("archived_at")) db.exec("alter table files add column archived_at integer")
if (!columns("files").includes("share_token")) db.exec("alter table files add column share_token text")
if (!columns("images").includes("display_width")) db.exec("alter table images add column display_width real")
db.exec("create unique index if not exists idx_files_share_token on files(share_token) where share_token is not null")
