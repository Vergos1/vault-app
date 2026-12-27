import { createContext } from 'react'

/**
 * Heading level of `SectionLabel`s under it: 3 in a record beside a list (its title is h2), 2 on a record's own page,
 * whose title is the page's h1 (`InlineTitle level={1}`) — `<SectionLevelContext value={2}>` around the page.
 */
export const SectionLevelContext = createContext<2 | 3>(3)
