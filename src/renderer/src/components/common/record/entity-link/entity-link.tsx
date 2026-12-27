import type { ReactNode, ReactElement } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ENTITY_META } from '@shared/entity-types'
import type { EntitySummary } from '@shared/domain/common'
import { ENTITY_ICON } from '@/app/navigation'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle
} from '@/components/ui/item'
import { useOpenEntity } from '../use-open-entity'
import { FavoriteMark } from '../favorite-mark'
import { entityMenu, type EntityMenuContext } from '@/components/common/record-menu'
import { forwardCardClick } from '@/components/common/record/record-card'
import { RecordMenu, RecordMenuButton } from '@/components/common/record-menu'

/**
 * A compact row pointing to any entity (shadcn Item) — used by links, pins, search, recent. Right click (and «⋯»
 * where the row has no trailing controls of its own) opens the record menu: `menu` adds what the place offers
 * («Прибрати зв’язок», «Зняти мітку»), `menu={false}` turns it off.
 * The title is the row's stretched button (as a card's, useCardLink): its `::after` covers the row, so a click
 * anywhere opens the record, while trailing controls («Прибрати зв’язок») sit above it as siblings — a row that was
 * itself a button held buttons inside (nested controls: a screen reader read them as one).
 */
export function EntityRow({
  item,
  trailing,
  className,
  onOpen,
  menu,
  kind
}: {
  item: EntitySummary
  /** What the row is, instead of the type's name: a regular payment borrows the event type in «Підсумки тижня». */
  kind?: string
  trailing?: ReactNode
  className?: string
  onOpen?: () => void
  menu?: EntityMenuContext | false
}): ReactElement {
  const open = useOpenEntity()
  const Icon = ENTITY_ICON[item.type]
  const meta = [kind ?? ENTITY_META[item.type].label, item.subtitle].filter(Boolean).join(' · ')
  const row = (
    <Item
      size="xs"
      className={cn(
        'group relative cursor-pointer hover:bg-(--tile-hover) group-hover/record-menu:bg-(--tile-hover)',
        // The ring of the focused title button goes round the whole row.
        'has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-ring',
        menu === false && className
      )}
      // The meta line is lifted above the stretched area for its tooltip: a click on it opens the record all the same.
      onClick={forwardCardClick}
    >
      {/* foreground/7 reads on card, surface and the hover tile alike: bg-surface vanished on a surface card and
            the circle only appeared on hover. */}
      <ItemMedia variant="icon" className="bg-foreground/7">
        <Icon />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle className="w-full gap-1.5 text-body">
          {/* `translate-none`: a pressed button's shift makes it the containing block of its ::after, and the
                stretched area would shrink to the title (record-card-title.tsx). */}
          <Button
            asChild
            variant="link"
            className="block min-w-0 truncate rounded-none font-[inherit] text-current no-underline after:absolute after:inset-0 hover:no-underline focus-visible:outline-none active:translate-none"
          >
            <button
              type="button"
              data-card-link=""
              onClick={() => (onOpen ? onOpen() : open(item))}
            >
              {/* The tooltip on the name only: on the button it showed over the whole row. */}
              <span title={item.title}>{item.title}</span>
            </button>
          </Button>
          <FavoriteMark entity={item} />
        </ItemTitle>
        {/* line-clamp-1, not truncate: ItemDescription's own line-clamp-2 wins over truncate and wrapped the meta.
              «Тип · деталь», the same separator as the link picker above it. break-all: a long word with no
              spaces (a board name) broke whole onto the hidden 2nd line and left «Картка ·…»; now it is cut where
              the line ends, like truncate. The full text is in the tooltip. */}
        <ItemDescription className="relative z-1 line-clamp-1 break-all text-meta" title={meta}>
          {meta}
        </ItemDescription>
      </ItemContent>
      {/* Above the title's stretched area, but only its controls answer their own clicks: a click on the rest (a pin
            mark, a time, the arrow) falls through to the row and opens the record. */}
      <ItemActions className="pointer-events-none relative z-10 [&_[tabindex='0']]:pointer-events-auto [&_a[href]]:pointer-events-auto [&_button]:pointer-events-auto">
        {trailing ??
          (menu === false ? (
            <ArrowUpRight className="pointer-events-none size-4 text-muted-foreground opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100" />
          ) : (
            // The «⋯» beside the row (never inside its button) stands over this room.
            <span aria-hidden className="size-6" />
          ))}
      </ItemActions>
    </Item>
  )
  if (menu === false) return row
  return (
    // The row's own margins go on the area, so the «⋯» stands over the room the row keeps for it.
    <RecordMenu def={entityMenu} record={item} ctx={{ onOpen, ...menu }} className={className}>
      {row}
      {trailing === undefined && (
        <RecordMenuButton onHover className="absolute top-1/2 right-2.5 -mt-3" />
      )}
    </RecordMenu>
  )
}
