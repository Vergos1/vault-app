/**
 * «Відновити» really brings the data back: a database with records, tags, links, pins, files, events, money, access
 * secrets and the phone ledger → backup → changes and deletions → restore → every table holds the same rows (by
 * content), the database is healthy, search finds the restored text, the files are back and the secrets still open.
 * The way back: the safety copy made before the restore brings the replaced state back the same way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { AppPaths } from '@main/core/paths'
import { ConfigStore } from '@main/core/config-store'
import { EventBus } from '@main/core/event-bus'
import { BackupService } from '@main/services/backup-service'
import { FinanceModule } from '@main/domains/finance'
import { PinService } from '@main/services/pin-service'
import { FreelanceModule } from '@main/domains/freelance'
import { openVault, type Vault } from './support/vault'
import { noOutside } from './support/outside'
import { fileTree, health, tableRows } from './support/backup-data'

/** safeStorage of «this computer»: what it sealed it opens, anything else it refuses (like DPAPI). */
vi.mock('electron', async () => {
  const { electronMock } = await import('./support/electron-mock')
  const KEY = 'this-pc:'
  return {
    ...electronMock,
    BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
    Notification: { isSupported: () => false },
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (plain: string) => Buffer.from(KEY + plain, 'utf8'),
      decryptString: (b: Buffer) => {
        const text = b.toString('utf8')
        if (!text.startsWith(KEY)) throw new Error('sealed elsewhere')
        return text.slice(KEY.length)
      }
    }
  }
})
vi.mock('@main/core/logger', async () => (await import('./support/electron-mock')).loggerMock)

/** Archives of a whole database with files: generous under a busy CPU (5 s timed out before). */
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
    outside: noOutside,
    secrets: v.m.secrets
  })
})
afterEach(() => {
  config.flush()
  v.close()
})

const TOKEN = 'Ґрунтовкафасадна'

interface Made {
  boardId: string
  cardId: string
  credentialId: string
  expenseId: string
}

/** Data in many tables, through the modules where they exist and raw SQL for the phone ledger (service data). */
async function fill(): Promise<Made> {
  const fin = new FinanceModule(v.m, new FreelanceModule(v.m, v.crm))
  v.registry.register(fin.debts.descriptor)
  const board = await v.api.boards.create({ title: `Ремонт ${TOKEN}` })
  const col = v.boards.columns(board.id).find((c) => !c.isDone)!
  const card = await v.api.cards.create({ boardId: board.id, columnId: col.id, title: 'Стіни' })
  const client = await v.api.clients.create({ name: 'Марта' })
  const project = await v.api.projects.create({ title: 'Сайт', clientId: client.id })
  const cred = await v.crm
    .credentialsApi()
    .create({ kind: 'account', projectId: project.id, label: 'Хостинг', secret: 'pa$$-ї' })
  await v.api.events.create({ title: 'Зустріч', startAt: new Date(2026, 5, 1, 10).getTime() })
  const tag = v.tags.create({ name: 'дім', color: null })
  v.tags.setOn(tag.id, { type: 'board', id: board.id }, true)
  v.links.create({ fromType: 'board', fromId: board.id, toType: 'client', toId: client.id })
  const src = join(v.dir, 'plan.txt')
  writeFileSync(src, 'план кухні')
  await v.m.attachments.add({ type: 'board', id: board.id }, { kind: 'path', path: src })
  rmSync(src)
  new PinService(v.db, v.registry).toggle({ type: 'board', id: board.id }, 'favorite')
  const money = fin.api()
  const expense = await money.createExpense({
    title: 'Фарба',
    amount: 40,
    currency: 'USD',
    at: new Date(2026, 5, 2, 12).getTime()
  })
  await money.createIncome({ title: 'Аванс', amount: 900, currency: 'UAH', at: 1 })
  const debt = await fin.debts.api().create({
    title: 'Кредитка',
    kind: 'card',
    currency: 'UAH',
    startBalance: 1000,
    startAt: 1
  })
  await fin.debts.api().addEntry({ debtId: debt.id, kind: 'borrow', at: 2, amount: 50 })
  v.db.sqlite
    .prepare(
      `INSERT INTO phone_inbox (id, op, state, ref_type, ref_id, received_at, done_at, acked)
       VALUES ('in-1', 'card', 'applied', 'card', ?, 5, 6, 1)`
    )
    .run(card.id)
  return { boardId: board.id, cardId: card.id, credentialId: cred.id, expenseId: expense.id }
}

/** The tables the round trip must cover: a fill that misses one would prove nothing about it. */
const COVERED = [
  'boards',
  'cards',
  'clients',
  'projects',
  'credentials',
  'events',
  'tags',
  'entity_tags',
  'entity_links',
  'pins',
  'attachments',
  'expenses',
  'incomes',
  'debts',
  'debt_entries',
  'phone_inbox'
]

describe('restore round trip', () => {
  it(
    'every table, the files, search and secrets come back as they were at the backup',
    async () => {
      const made = await fill()
      const atBackup = tableRows(v.db.sqlite)
      for (const t of COVERED) expect(atBackup[t]?.length, t).toBeGreaterThan(0)
      const filesAtBackup = fileTree(paths.filesDir)
      expect(Object.keys(filesAtBackup)).toHaveLength(1)
      const storedSecret = (
        v.db.sqlite.prepare('SELECT secret FROM credentials').get() as { secret: string }
      ).secret
      expect(storedSecret.startsWith('enc:')).toBe(true)

      const file = (await backups.create({ saveAs: false }))!.path

      // After the backup: renamed, removed, added, a file gone from disk, the ledger cleared.
      await v.api.boards.update({ id: made.boardId, patch: { title: 'Інша назва' } })
      await v.api.cards.remove(made.cardId)
      await v.crm.credentialsApi().remove(made.credentialId)
      v.db.sqlite.prepare('DELETE FROM phone_inbox').run()
      v.db.sqlite.prepare('DELETE FROM entity_tags').run()
      await v.api.boards.create({ title: 'Після бекапу Жовтозілля' })
      rmSync(paths.filesDir, { recursive: true, force: true })
      expect(tableRows(v.db.sqlite)).not.toEqual(atBackup)

      await expect(backups.restore(file)).resolves.toBe(true)

      expect(tableRows(v.db.sqlite)).toEqual(atBackup)
      expect(health(v.db.sqlite)).toEqual({ integrity: 'ok', fk: [] })
      expect(fileTree(paths.filesDir)).toEqual(filesAtBackup)
      // The index is rebuilt for the restored rows: the old text is found, the newer one is not.
      expect(v.search.query({ text: TOKEN }).map((h) => h.id)).toContain(made.boardId)
      expect(v.search.query({ text: 'Жовтозілля' })).toEqual([])
      // Same computer: the sealed value is the same bytes and still opens; no «another computer» notice.
      expect(await v.crm.credentialsApi().reveal(made.credentialId)).toBe('pa$$-ї')
      expect(config.restoreSecretsNotice).toBe(false)
    },
    HEAVY
  )

  it(
    'the safety copy made before the restore brings the replaced state back',
    async () => {
      await fill()
      const file = (await backups.create({ saveAs: false }))!.path
      const later = await v.api.boards.create({ title: 'Зроблено після бекапу' })
      const src = join(v.dir, 'later.txt')
      writeFileSync(src, 'пізніше')
      await v.m.attachments.add({ type: 'board', id: later.id }, { kind: 'path', path: src })
      const replaced = tableRows(v.db.sqlite)
      const replacedFiles = fileTree(paths.filesDir)

      await backups.restore(file)
      expect(tableRows(v.db.sqlite)).not.toEqual(replaced)
      const safety = backups.list().find((b) => b.fileName.startsWith('vault-pre-restore-'))
      expect(safety).toBeDefined()

      await expect(backups.restore(safety!.path)).resolves.toBe(true)
      expect(tableRows(v.db.sqlite)).toEqual(replaced)
      expect(fileTree(paths.filesDir)).toEqual(replacedFiles)
      expect(health(v.db.sqlite)).toEqual({ integrity: 'ok', fk: [] })
    },
    HEAVY
  )
})
