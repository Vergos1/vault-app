/**
 * Going back across a schema change. A database of the version before the last rename (0035, `fixes` → `problems`)
 * with a row in every table: the update keeps a `pre-update-…db` copy and migrates; the copy put back by hand (the
 * way the guide describes: «Відновити з файлу» takes only `.vaultbak`) opens in the older version as it was and
 * migrates again in this one with every row, cascade children included. A `.vaultbak` made by an older version is
 * migrated on restore to the same rows as a direct update.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import Database from 'better-sqlite3'
import { DbContext } from '@main/db/client'
import { AppPaths } from '@main/core/paths'
import { ConfigStore } from '@main/core/config-store'
import { EventBus } from '@main/core/event-bus'
import { BackupService } from '@main/services/backup-service'
import { openVault, type Vault } from './support/vault'
import { noOutside } from './support/outside'
import {
  MIGRATIONS,
  backupArchive,
  fileTree,
  fillEveryTable,
  health,
  journalTags,
  makeDatabase,
  migrationsBefore,
  tableRows
} from './support/backup-data'

vi.mock('electron', async () => {
  const { electronMock } = await import('./support/electron-mock')
  return {
    ...electronMock,
    BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
    Notification: { isSupported: () => false },
    dialog: { showMessageBox: async () => ({ response: 0 }) }
  }
})
vi.mock('@main/core/logger', async () => (await import('./support/electron-mock')).loggerMock)

const HEAVY = 60_000
const RENAME = journalTags().find((t) => t.startsWith('0035_'))!

let v: Vault
let paths: AppPaths
let config: ConfigStore
beforeEach(() => {
  v = openVault()
  paths = new AppPaths(v.dir)
  config = new ConfigStore(join(v.dir, 'config.json'))
})
afterEach(() => {
  config.flush()
  v.close()
})

const service = (): BackupService =>
  new BackupService(v.db, paths, config, v.search, new EventBus(), {
    folderCopies: true,
    outside: noOutside
  })

/** A row in every table of the older schema, plus a problem with its tag, pin and a link to it in a note. */
function fillOld(s: Database.Database): void {
  fillEveryTable(s)
  const fix = (s.prepare('SELECT id FROM fixes').get() as { id: string }).id
  const tag = (s.prepare('SELECT id FROM tags').get() as { id: string }).id
  s.prepare("INSERT INTO entity_tags (entity_type, entity_id, tag_id) VALUES ('fix', ?, ?)").run(
    fix,
    tag
  )
  s.prepare(
    "INSERT INTO pins (entity_type, entity_id, kind, position, created_at) VALUES ('fix', ?, 'pin', 0, 1)"
  ).run(fix)
  s.prepare('UPDATE notes SET body = ?').run(`Див. [помилку](vault:fix/${fix})`)
}

/** An older database at `file`, its rows and the migrations folder of that older version. */
function olderDatabase(file: string): { rows: Record<string, string[]>; old: string } {
  const old = migrationsBefore(RENAME, join(v.dir, 'old-migrations'))
  makeDatabase(file, old, fillOld)
  const s = new Database(file, { readonly: true })
  try {
    return { rows: tableRows(s), old }
  } finally {
    s.close()
  }
}

/** Opens `file` with `migrations` (as the version they belong to would), returns its rows and health. */
function openAs(
  file: string,
  migrations: string,
  backupsDir: string,
  version: string
): { rows: Record<string, string[]>; health: ReturnType<typeof health>; migrated: number } {
  const db = new DbContext(file, migrations, backupsDir, version)
  db.open()
  try {
    return { rows: tableRows(db.sqlite), health: health(db.sqlite), migrated: db.migratedOnOpen }
  } finally {
    db.close()
  }
}

/** `rows` of the older schema as this version names them: the table renamed, nothing else asserted here. */
const renamed = (rows: Record<string, string[]>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(rows)
      .filter(([t]) => t !== '__drizzle_migrations')
      .map(([t, r]) => [t === 'fixes' ? 'problems' : t, r.length])
  )

describe('a pre-update copy', () => {
  it(
    'put back by hand, opens in the older version as it was and migrates again with every row',
    async () => {
      const data = join(v.dir, 'data')
      mkdirSync(data)
      const file = join(data, 'vault.db')
      const backupsDir = join(data, 'backups')
      const { rows: older, old } = olderDatabase(file)
      expect(older.fixes).toHaveLength(1)

      // The update: a copy first, then the migrations; every older table keeps its rows.
      const updated = openAs(file, MIGRATIONS, backupsDir, '0.1.0-beta.200')
      expect(updated.migrated).toBe(journalTags().length - journalTags(old).length)
      expect(updated.health).toEqual({ integrity: 'ok', fk: [] })
      for (const [t, n] of Object.entries(renamed(older)))
        expect(updated.rows[t]?.length, t).toBe(n)
      expect(updated.rows.fixes).toBeUndefined()
      expect(updated.rows.entity_tags.some((r) => r.includes('"entity_type":"problem"'))).toBe(true)
      const copies = readdirSync(backupsDir).filter((f) =>
        f.startsWith('pre-update-0.1.0-beta.200-')
      )
      expect(copies).toHaveLength(1)
      const copy = join(backupsDir, copies[0])

      // In the new version parents go and their cascade children with them: the reason to go back.
      const db = new Database(file)
      db.pragma('foreign_keys = ON')
      for (const t of ['boards', 'projects', 'clients', 'tags', 'debts', 'applications'])
        db.prepare(`DELETE FROM ${t}`).run()
      for (const t of ['cards', 'credentials', 'entity_tags', 'debt_entries'])
        expect((db.prepare(`SELECT count(*) AS c FROM ${t}`).get() as { c: number }).c, t).toBe(0)
      db.close()

      // The guide's steps: Vault closed, vault.db set aside, the copy put in its place.
      renameSync(file, join(data, 'vault-new.db'))
      copyFileSync(copy, file)

      // The older version sees exactly its data and makes no copy of its own (nothing to migrate).
      const back = openAs(file, old, backupsDir, '0.1.0-beta.110')
      expect(back.migrated).toBe(0)
      expect(back.rows).toEqual(older)
      expect(back.health).toEqual({ integrity: 'ok', fk: [] })
      expect(readdirSync(backupsDir).filter((f) => f.startsWith('pre-update-'))).toHaveLength(1)

      // Updating again later (a newer beta: copies are named to the second) gives the rows of the first update.
      const again = openAs(file, MIGRATIONS, backupsDir, '0.1.0-beta.201')
      expect(again.rows).toEqual(updated.rows)
      expect(again.health).toEqual({ integrity: 'ok', fk: [] })
      expect(readdirSync(backupsDir).filter((f) => f.startsWith('pre-update-'))).toHaveLength(2)
    },
    HEAVY
  )

  it(
    '«Відновити з файлу» refuses it (not a .vaultbak) and the current data stays',
    async () => {
      const file = join(v.dir, 'pre-update-0.1.0-beta.110-2026-12-01T10-00-00.db')
      olderDatabase(file)
      v.boards.createBoard({ title: 'Живе' })
      const before = tableRows(v.db.sqlite)
      const backups = service()
      await expect(backups.restore(file)).rejects.toThrow('Файл пошкоджений або це не бекап Vault')
      expect(tableRows(v.db.sqlite)).toEqual(before)
      expect(backups.list()).toEqual([])
    },
    HEAVY
  )
})

describe('a .vaultbak made by an older version', () => {
  it(
    'is migrated on restore to the same rows as a direct update, with its files',
    async () => {
      const file = join(v.dir, 'older.db')
      olderDatabase(file)
      const bytes = readFileSync(file)
      // What a direct update of the same database gives.
      const direct = join(v.dir, 'direct.db')
      writeFileSync(direct, bytes)
      const expected = openAs(direct, MIGRATIONS, join(v.dir, 'direct-backups'), 'x').rows

      const archive = join(v.dir, 'older.vaultbak')
      writeFileSync(
        archive,
        await backupArchive(bytes, '0.0.0-beta.1', { '2026/01/a.txt': 'вкладення' })
      )
      v.boards.createBoard({ title: 'Нове, зникне' })
      await expect(service().restore(archive)).resolves.toBe(true)

      expect(tableRows(v.db.sqlite)).toEqual(expected)
      expect(health(v.db.sqlite)).toEqual({ integrity: 'ok', fk: [] })
      expect(fileTree(paths.filesDir)).toEqual({
        '2026/01/a.txt': Buffer.from('вкладення').toString('base64')
      })
    },
    HEAVY
  )
})
