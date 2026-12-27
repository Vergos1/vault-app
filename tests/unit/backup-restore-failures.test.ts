/**
 * A restore that cannot or must not happen leaves the current data exactly as it was (compared by content): a cut
 * archive, another program's zip, a cut database inside, a backup of a newer Vault, and a failure in the middle of the
 * swap (the restored database fails its migrations). And the copy being restored from is never rotated out by the
 * safety copy the restore makes first — not even when the restore then fails and the person has to try again.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs, { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'fs'
import { syncBuiltinESMExports } from 'module'
import { join } from 'path'
import Database from 'better-sqlite3'
import { AppPaths } from '@main/core/paths'
import { ConfigStore } from '@main/core/config-store'
import { EventBus } from '@main/core/event-bus'
import { BackupService } from '@main/services/backup-service'
import { unzipAsync, zipAsync } from '@main/core/zip'
import { openVault, type Vault } from './support/vault'
import { noOutside } from './support/outside'
import { backupArchive, fileTree, health, tableRows } from './support/backup-data'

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

/** A rename that fails like Windows does when Explorer or an antivirus holds the folder. */
let busy: null | ((from: string) => boolean) = null
const realRename = fs.renameSync
beforeAll(() => {
  fs.renameSync = (from, to) => {
    if (busy?.(String(from)))
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    realRename(from, to)
  }
  syncBuiltinESMExports()
})
afterAll(() => {
  fs.renameSync = realRename
  syncBuiltinESMExports()
})

const HEAVY = 60_000

let v: Vault
let paths: AppPaths
let config: ConfigStore
let backups: BackupService
beforeEach(() => {
  v = openVault()
  paths = new AppPaths(v.dir)
  config = new ConfigStore(join(v.dir, 'config.json'))
  backups = new BackupService(v.db, paths, config, v.search, new EventBus(), {
    folderCopies: true,
    outside: noOutside
  })
})
afterEach(() => {
  busy = null
  config.flush()
  v.close()
})

/** Live data with a file; returns a check that the data, the files and the backups list are as they were. */
async function liveData(): Promise<() => void> {
  v.boards.createBoard({ title: 'Живе' })
  mkdirSync(paths.filesDir, { recursive: true })
  writeFileSync(join(paths.filesDir, 'mine.txt'), 'моє')
  const rows = tableRows(v.db.sqlite)
  const files = fileTree(paths.filesDir)
  const list = backups.list().map((b) => b.fileName)
  return () => {
    expect(tableRows(v.db.sqlite)).toEqual(rows)
    expect(fileTree(paths.filesDir)).toEqual(files)
    expect(health(v.db.sqlite)).toEqual({ integrity: 'ok', fk: [] })
    expect(backups.list().map((b) => b.fileName)).toEqual(list)
    // Still a working database: a new record is written.
    expect(v.boards.createBoard({ title: 'Ще одна' }).title).toBe('Ще одна')
  }
}

/** A real backup of this database, its archive entries changed by `edit`, saved aside. */
async function edited(edit: (files: Record<string, Uint8Array>) => void): Promise<string> {
  const made = (await backups.create({ saveAs: false }))!
  const files = await unzipAsync(readFileSync(made.path))
  fs.rmSync(made.path)
  edit(files)
  const out = join(v.dir, 'edited.vaultbak')
  writeFileSync(out, await zipAsync(files))
  return out
}

describe('a restore that is refused leaves everything as it was', () => {
  it(
    'a cut archive, another program’s zip, a zip without the database',
    async () => {
      const whole = readFileSync((await backups.create({ saveAs: false }))!.path)
      fs.rmSync(backups.list()[0].path)
      const unchanged = await liveData()
      const cut = join(v.dir, 'cut.vaultbak')
      writeFileSync(cut, whole.subarray(0, Math.floor(whole.length / 2)))
      const other = join(v.dir, 'photos.zip')
      writeFileSync(other, await zipAsync({ 'a.jpg': new Uint8Array([1, 2, 3]) }))
      const noDb = join(v.dir, 'no-db.vaultbak')
      const manifestOnly = await unzipAsync(await backupArchive(new Uint8Array(), 'test'))
      delete manifestOnly['vault.db']
      writeFileSync(noDb, await zipAsync(manifestOnly))
      for (const file of [cut, other, noDb])
        await expect(backups.restore(file), file).rejects.toThrow(
          'Файл пошкоджений або це не бекап Vault'
        )
      unchanged()
    },
    HEAVY
  )

  it(
    'a cut database inside a whole archive',
    async () => {
      const file = await edited((f) => {
        f['vault.db'] = f['vault.db'].subarray(0, Math.floor(f['vault.db'].length * 0.6))
      })
      const unchanged = await liveData()
      await expect(backups.restore(file)).rejects.toThrow('База в бекапі пошкоджена')
      unchanged()
    },
    HEAVY
  )

  it(
    'a backup of a newer Vault',
    async () => {
      const file = join(v.dir, 'newer.vaultbak')
      writeFileSync(file, await backupArchive(new Uint8Array([1]), '99.0.0'))
      const unchanged = await liveData()
      await expect(backups.restore(file)).rejects.toThrow(/новішою версією Vault/)
      unchanged()
    },
    HEAVY
  )
})

describe('a failure in the middle of the swap', () => {
  it(
    'the restored database fails its migrations: the current data and files are put back and work',
    async () => {
      // One migration looks pending in the backup, and recording it is refused: migrate() throws after the swap.
      const file = await edited((f) => {
        const tmp = join(v.dir, 'inner.db')
        writeFileSync(tmp, f['vault.db'])
        const s = new Database(tmp)
        s.exec(`DELETE FROM __drizzle_migrations
          WHERE rowid = (SELECT rowid FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1);
          CREATE TRIGGER no_more BEFORE INSERT ON __drizzle_migrations BEGIN SELECT RAISE(ABORT, 'boom'); END;`)
        s.close()
        f['vault.db'] = readFileSync(tmp)
      })
      const unchanged = await liveData()
      await expect(backups.restore(file)).rejects.toThrow(/Поточні дані залишилися як були/)
      // The safety copy made before the swap is the only new file in the backups folder.
      const copies = backups.list().filter((b) => b.fileName.startsWith('vault-pre-restore-'))
      expect(copies).toHaveLength(1)
      fs.rmSync(copies[0].path)
      unchanged()
    },
    HEAVY
  )
})

describe('the copy being restored from', () => {
  /** A real backup, made «an hour ago», behind two newer regular backups with backupKeep 1. */
  async function oldBackup(): Promise<string> {
    const file = (await backups.create({ saveAs: false }))!.path
    const hourAgo = new Date(Date.now() - 60 * 60_000)
    utimesSync(file, hourAgo, hourAgo)
    for (const d of [1, 2])
      writeFileSync(join(paths.backupsDir, `vault-2026-02-0${d}_00-00-00.vaultbak`), 'newer')
    config.updateSettings({ backupKeep: 1 })
    return file
  }

  it(
    'is not rotated out when the restore fails: the person can try again',
    async () => {
      const file = await oldBackup()
      mkdirSync(paths.filesDir, { recursive: true })
      busy = (from) => from === paths.filesDir
      await expect(backups.restore(file)).rejects.toThrow(/Поточні дані залишилися як були/)
      expect(existsSync(file)).toBe(true)
      busy = null
      await expect(backups.restore(file)).resolves.toBe(true)
    },
    HEAVY
  )

  it(
    'is not rotated out by a successful restore either',
    async () => {
      const file = await oldBackup()
      await expect(backups.restore(file)).resolves.toBe(true)
      expect(existsSync(file)).toBe(true)
    },
    HEAVY
  )

  it(
    'the oldest of the safety copies stays while it is the one being restored',
    async () => {
      const file = (await backups.create({ saveAs: false, label: 'pre-restore' }))!.path
      const hourAgo = new Date(Date.now() - 60 * 60_000)
      utimesSync(file, hourAgo, hourAgo)
      for (const d of [1, 2])
        writeFileSync(
          join(paths.backupsDir, `vault-pre-restore-2026-02-0${d}_00-00-00.vaultbak`),
          'newer'
        )
      await expect(backups.restore(file)).resolves.toBe(true)
      expect(existsSync(file)).toBe(true)
    },
    HEAVY
  )
})
