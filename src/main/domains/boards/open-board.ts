import { eq } from 'drizzle-orm'
import type { EntityRef } from '@shared/domain/common'
import { cards } from '../../db/schema'
import type { ChatBoard } from '../../services/ai/board-prompt'
import type { BoardsStore } from './store'

/** The live board of an open board or card, as the AI chat reads it; null for anything else. */
export function openBoard(store: BoardsStore, ref: EntityRef): ChatBoard | null {
  if (ref.type !== 'board' && ref.type !== 'card') return null
  const openCard = ref.type === 'card' ? store.cardsWhere(eq(cards.id, ref.id))[0] : null
  const boardId = ref.type === 'board' ? ref.id : openCard?.boardId
  const [board] = boardId ? store.listBoards({ ids: [boardId] }) : []
  if (!board) return null
  const all = store.cardsWhere(eq(cards.boardId, board.id))
  return {
    title: board.title,
    openCardId: openCard?.id ?? null,
    columns: store.columns(board.id).map((column) => ({
      title: column.title,
      isDone: column.isDone,
      cards: all.filter((card) => card.columnId === column.id)
    }))
  }
}
