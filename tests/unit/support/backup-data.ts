/**
 * Helpers for the backup round-trip tests: what a database and the files folder hold, compared by content (not by
 * counts), a database at an older migration state, a row in every table and a backup archive put together by hand.
 * No Electron here: only better-sqlite3, fs and the zip wrappers.
 */
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, relative, resolve, sep } from 'path'
import type Database from 'better-sqlite3'
import { DbContext } from '@main/db/client'
import { zipAsync } from '@main/core/zip'

export const MIGRATIONS = resolve('src/main/db/migrations')

/** Tags of the migration journal shipped with this version, in order. */
export function journalTags(dir = MIGRATIONS): string[] {
  const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string }[]
  }
  return journal.entries.map((e) => e.tag)
}

/** A copy of the migrations folder whose journal stops before `tag`: the schema of an older Vault. */
export function migrationsBefore(tag: string, into: string): string {
  cpSync(MIGRATIONS, into, { recursive: true })
  const file = join(into, 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: { tag: string }[] }
  journal.entries = journal.entries.filter((e) => e.tag < tag)
  writeFileSync(file, JSON.stringify(journal))
  return into
}

/** Creates `file` with the migrations of `migrations`, fills it by `fill` and closes it. */
export function makeDatabase(
  file: string,
  migrations: string,
  fill: (s: Database.Database) => void
): void {
  const db = new DbContext(file, migrations)
  db.open()
  try {
    fill(db.sqlite)
  } finally {
    db.close()
  }
}

/** FTS5 tables and their shadow tables: derived data, rebuilt or kept in sync by triggers, compared by search. */
function derivedTables(s: Database.Database): Set<string> {
  const virtual = (
    s
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE VIRTUAL%'")
      .all() as { name: string }[]
  ).map((r) => r.name)
  const all = (
    s.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  ).map((r) => r.name)
  return new Set(all.filter((n) => virtual.some((v) => n === v || n.startsWith(`${v}_`))))
}

const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`

/** Every row of every table (FTS excluded), each row as JSON, sorted: equal maps mean equal data. */
export function tableRows(s: Database.Database): Record<string, string[]> {
  const derived = derivedTables(s)
  const tables = (
    s
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all() as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => !derived.has(n))
  const out: Record<string, string[]> = {}
  for (const t of tables)
    out[t] = (s.prepare(`SELECT * FROM ${quote(t)}`).all() as unknown[])
      .map((r) => JSON.stringify(r))
      .sort()
  return out
}

/** `relative/path` → base64 of the bytes, for every file under `dir` (nothing when it is missing). */
export function fileTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const abs = join(d, name)
      if (statSync(abs).isDirectory()) walk(abs)
      else out[relative(dir, abs).split(sep).join('/')] = readFileSync(abs).toString('base64')
    }
  }
  if (existsSync(dir)) walk(dir)
  return out
}

/** integrity_check and foreign_key_check of an open database: both clean is `{ integrity: 'ok', fk: [] }`. */
export function health(s: Database.Database): { integrity: unknown; fk: unknown } {
  return {
    integrity: s.pragma('integrity_check', { simple: true }),
    fk: s.pragma('foreign_key_check')
  }
}

interface Column {
  name: string
  type: string
  notnull: number
  pk: number
}
interface ForeignKey {
  table: string
  from: string
  to: string | null
}

/**
 * One row in every table of the schema, parents first, every foreign key pointing at its parent's row: whatever the
 * schema of this version is, each ON DELETE CASCADE child has data hanging on its parent. Values are plain markers
 * (`<table>.<column>`, 1, 1.5): the tests read the data back by content, not through the modules.
 */
export function fillEveryTable(s: Database.Database): void {
  const derived = derivedTables(s)
  const tables = (
    s
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'"
      )
      .all() as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => !derived.has(n))
  const info = new Map(
    tables.map((t) => [
      t,
      {
        cols: s.pragma(`table_info(${quote(t)})`) as Column[],
        fks: (s.pragma(`foreign_key_list(${quote(t)})`) as ForeignKey[]).filter(
          (f) => f.table !== t
        )
      }
    ])
  )
  const made = new Map<string, Record<string, unknown>>()
  const insert = (t: string): void => {
    if (made.has(t)) return
    const { cols, fks } = info.get(t)!
    for (const f of fks) insert(f.table)
    const row: Record<string, unknown> = {}
    for (const c of cols) {
      const fk = fks.find((f) => f.from === c.name)
      if (fk) {
        const parent = made.get(fk.table)!
        const to = fk.to ?? info.get(fk.table)!.cols.find((p) => p.pk)!.name
        row[c.name] = parent[to]
      } else if (/INT/i.test(c.type)) row[c.name] = 1
      else if (/REAL|FLOA|DOUB/i.test(c.type)) row[c.name] = 1.5
      else row[c.name] = `${t}.${c.name}`
    }
    const names = Object.keys(row)
    s.prepare(
      `INSERT INTO ${quote(t)} (${names.map(quote).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`
    ).run(...names.map((n) => row[n]))
    made.set(t, row)
  }
  for (const t of tables) insert(t)
}

/** A `.vaultbak` put together by hand: the manifest of `appVersion`, the database bytes and `files/…`. */
export async function backupArchive(
  db: Uint8Array,
  appVersion: string,
  files: Record<string, string> = {}
): Promise<Uint8Array> {
  const entries: Record<string, Uint8Array> = {
    'manifest.json': new TextEncoder().encode(
      JSON.stringify({ format: 'vault-backup', version: 1, appVersion, createdAt: 1 })
    ),
    'vault.db': db
  }
  for (const [name, text] of Object.entries(files))
    entries[`files/${name}`] = new TextEncoder().encode(text)
  return zipAsync(entries)
}
