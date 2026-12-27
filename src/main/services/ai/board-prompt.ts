/**
 * The board of the open record as the chat sends it: its columns and cards with their state, so «що в роботі»,
 * «що застрягло», «що далі» are answered without the person retelling the board. Titles only, no descriptions.
 */

import { format } from 'date-fns'
import type { Card } from '@shared/domain/boards'
import { isOverdue } from '@shared/due'

/** Characters for the whole block (≈ 3 000 tokens). */
export const BOARD_BUDGET = 9000
/** Finished cards listed per «Готово» column, the latest changed first; the rest are only counted. */
export const DONE_LISTED = 10

export interface ChatBoardCard {
  id: string
  title: string
  priority: Card['priority']
  dueAt: number | null
  updatedAt: number
  checklistDone: number
  checklistTotal: number
}

export interface ChatBoard {
  title: string
  /** The card open on the screen; null — the board itself is. */
  openCardId: string | null
  columns: { title: string; isDone: boolean; cards: ChatBoardCard[] }[]
}

const DAY = 86_400_000

/** One line, and nothing that could close the data tag. */
const clean = (s: string): string => s.replace(/\s+/g, ' ').replace(/</g, '‹').replace(/"/g, '“')

function cardLine(card: ChatBoardCard, done: boolean, now: number, open: boolean): string {
  const idle = Math.floor((now - card.updatedAt) / DAY)
  return [
    `- «${clean(card.title)}»`,
    card.priority !== 'none' && `priority ${card.priority}`,
    card.dueAt &&
      `due ${format(card.dueAt, 'yyyy-MM-dd')}${isOverdue(card.dueAt, done, now) ? ' (overdue)' : ''}`,
    card.checklistTotal > 0 && `checklist ${card.checklistDone}/${card.checklistTotal}`,
    !done && idle > 0 && `unchanged for ${idle} days`,
    open && 'open on the screen'
  ]
    .filter(Boolean)
    .join(' · ')
}

export function boardBlock(board: ChatBoard, now: number): string {
  // Unfinished columns take the budget first; the block still reads in the board's order.
  const order = [...board.columns.keys()].sort(
    (a, b) => Number(board.columns[a].isDone) - Number(board.columns[b].isDone)
  )
  const parts: string[] = []
  let used = 0
  for (const i of order) {
    const column = board.columns[i]
    const cards = column.isDone
      ? [...column.cards].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, DONE_LISTED)
      : column.cards
    const lines: string[] = []
    for (const card of cards) {
      const line = cardLine(card, column.isDone, now, card.id === board.openCardId)
      if (used + line.length > BOARD_BUDGET) break
      used += line.length
      lines.push(line)
    }
    const hidden = column.cards.length - lines.length
    if (hidden) lines.push(`- … and ${hidden} more cards`)
    const state = column.isDone ? 'finished' : 'not finished'
    parts[i] = [
      `Column «${clean(column.title)}» (${state}, ${column.cards.length} cards):`,
      ...lines
    ].join('\n')
  }
  return [
    `<open_board title="${clean(board.title)}">`,
    ...parts,
    '</open_board>',
    'This is the board on the person’s screen. A card’s status is its column; answer about tasks from these cards',
    'by their names. «Stuck» means overdue or long unchanged; for «what next» weigh priority and due date.'
  ].join('\n')
}
