/**
 * What «Чат ШІ» reads from the base, wired to the registry and the search index (main/container uses this, tests too):
 * live records only, their own text only (never `indexOnly`, never an attached PDF), and nothing of a type kept from
 * AI (debts) — neither as a record nor as a link label inside another record (`registry.aiText`).
 */
import type { EntityRef } from '@shared/domain/common'
import { aiSafeText } from '@shared/wikilinks'
import type { ChatBoard } from './board-prompt'
import type { EntityRegistry } from '../../core/registry'
import type { SearchIndex } from '../search-index'
import type { AiChatBase } from './chat'

export function registryChatBase(deps: {
  registry: EntityRegistry
  search: SearchIndex
  boards: () => string[]
  board: (ref: EntityRef) => ChatBoard | null
}): AiChatBase {
  const { registry, search } = deps
  return {
    record: (ref) => {
      const doc = registry.aiText(ref)
      return doc ? { ref: { type: ref.type, id: ref.id }, title: doc.title, body: doc.body } : null
    },
    search: (words, { any, limit }) => {
      // Own text only: what an attached PDF says never decides which records go to a provider.
      const hits = search.query({ text: words.join(' '), limit: limit * 2 }, { any, ownText: true })
      // Types kept from AI (debts) are never offered, not even as a hit to read.
      return registry
        .summarize(hits.filter((h) => registry.aiVisible(h.type)))
        .slice(0, limit)
        .map((s) => ({ type: s.type, id: s.id }))
    },
    boards: deps.boards,
    board: (ref) => {
      const found = deps.board(ref)
      if (!found) return null
      // A link to a record kept from AI would carry its name inside a title.
      return {
        ...found,
        title: aiSafeText(found.title),
        columns: found.columns.map((column) => ({
          ...column,
          title: aiSafeText(column.title),
          cards: column.cards.map((card) => ({ ...card, title: aiSafeText(card.title) }))
        }))
      }
    }
  }
}
