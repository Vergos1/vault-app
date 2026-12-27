import { useContext, type ReactElement, type ReactNode } from 'react'
import { SectionLevelContext } from './section-level'

/**
 * Section title used in asides and editors («Мітки», «Зв’язки», «Файли»), with an optional action on the right.
 * Put the content 8px under it (`gap-2`): the row is as high as the title, so title → content reads like a field's
 * label → value (docs/design-system.md §8 «Підпис → значення»).
 */
export function SectionLabel({
  children,
  action,
  level
}: {
  children: ReactNode
  action?: ReactNode
  /** 2 for a section of the page itself, right under its h1; by default the level around (SectionLevelContext). */
  level?: 2 | 3
}): ReactElement {
  const around = useContext(SectionLevelContext)
  const Heading = (level ?? around) === 2 ? 'h2' : 'h3'
  return (
    // A narrow column: the action wraps under the title instead of squeezing it past its own words. The action
    // (an h-6 button) gives 8px back above and below, so it doesn't make the row taller than the title. It stays above
    // the content under it (z-1): the list pulled up under the row covered its bottom 3px and took those clicks.
    <div
      data-slot="section-label"
      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 [&>:not(h2,h3)]:relative [&>:not(h2,h3)]:z-1 [&>:not(h2,h3)]:-my-1"
    >
      <Heading className="min-w-0 text-caption leading-snug font-semibold break-words text-muted-foreground">
        {children}
      </Heading>
      {action}
    </div>
  )
}
