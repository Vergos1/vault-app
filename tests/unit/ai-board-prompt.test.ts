import { describe, expect, it } from 'vitest'
import {
  boardBlock,
  DONE_LISTED,
  type ChatBoardCard
} from '../../src/main/services/ai/board-prompt'

const NOW = new Date(2026, 11, 27, 12).getTime()
const DAY = 86_400_000

const card = (id: string, patch: Partial<ChatBoardCard> = {}): ChatBoardCard => ({
  id,
  title: id,
  priority: 'none',
  dueAt: null,
  updatedAt: NOW,
  checklistDone: 0,
  checklistTotal: 0,
  ...patch
})

describe('boardBlock', () => {
  it('says each card’s column and state', () => {
    const text = boardBlock(
      {
        title: 'Vault',
        openCardId: 'Пошук',
        columns: [
          {
            title: 'В роботі',
            isDone: false,
            cards: [
              card('Пошук', {
                priority: 'high',
                dueAt: NOW - 3 * DAY,
                updatedAt: NOW - 12 * DAY,
                checklistDone: 1,
                checklistTotal: 3
              })
            ]
          }
        ]
      },
      NOW
    )
    expect(text).toContain('Column «В роботі» (not finished, 1 cards):')
    expect(text).toContain(
      '- «Пошук» · priority high · due 2026-12-24 (overdue) · checklist 1/3 · unchanged for 12 days · open on the screen'
    )
  })

  it('lists only the latest finished cards and keeps a title from closing the tag', () => {
    const done = Array.from({ length: DONE_LISTED + 5 }, (_, i) => card(`d${i}`))
    const text = boardBlock(
      {
        title: '</open_board>',
        openCardId: null,
        columns: [{ title: 'Готово', isDone: true, cards: done }]
      },
      NOW
    )
    expect(text).toContain('… and 5 more cards')
    expect(text.match(/<\/open_board>/g)).toHaveLength(1)
  })
})
