import type { Page } from '@playwright/test'
import { expect, test, uid } from './fixtures'

/** Ctrl+V of a screenshot into a record's «Файли», the description field included. */

/** A paste event with a picture (and, optionally, text) on whatever has the focus. */
const paste = (win: Page, text?: string): Promise<void> =>
  win.evaluate((plain) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' }))
    if (plain) data.setData('text/plain', plain)
    const event = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true
    })
    ;(document.activeElement ?? document.body).dispatchEvent(event)
  }, text)

test('Ctrl+V in the description adds the picture to «Файли» once; a paste with text stays text', async ({
  vault
}) => {
  const { win, rpc, go } = vault
  const note = await rpc('notes.create', { title: `Скриншот ${uid()}`, body: '' })
  const ref = { type: 'note', id: note.id }

  await go(`/notes?open=${note.id}`)
  const text = win.getByRole('textbox', { name: 'Текст' })
  await text.click()

  await paste(win, 'просто текст')
  await expect(text).toContainText('просто текст')
  expect(await rpc('files.list', ref)).toHaveLength(0)

  await paste(win)
  await expect(win.getByText('Вставлене додано у «Файли»')).toBeVisible()
  await expect(win.getByText('shot.png')).toBeVisible()
  expect(await rpc('files.list', ref)).toHaveLength(1)
})

test('a screenshot pasted into a card shows on its tile as the number of files', async ({
  vault
}) => {
  const { win, rpc, go } = vault
  const board = await rpc('boards.create', { title: `Вкладення ${uid()}` })
  const { columns } = await rpc('boards.details', board.id)
  const card = await rpc('cards.create', {
    boardId: board.id,
    columnId: columns[0].id,
    title: `Картка ${uid()}`
  })

  await go(`/boards/${board.id}?card=${card.id}`)
  await expect(win.getByRole('dialog').getByText('Файли', { exact: true })).toBeVisible()
  await paste(win)
  await expect(win.getByRole('dialog').getByText('shot.png')).toBeVisible()
  await win.keyboard.press('Escape')
  await expect(win.getByRole('dialog')).toBeHidden()
  await expect(win.getByTitle('Вкладень: 1')).toBeVisible()
})
