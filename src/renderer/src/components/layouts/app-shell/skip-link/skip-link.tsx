import type { ReactElement } from 'react'
import { Button } from '@/components/ui/button'
import { focusHeading, focusIfAble, pageHeading } from '@/lib/ui/focus'

/** The id of the page panel (`<main>`) the link points at. */
export const MAIN_ID = 'main-content'

const TABBABLE =
  'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex="0"]'

/** Focus goes to the page's heading (as after a move to another page); a page without one — to its first control. */
function focusContent(): void {
  if (focusHeading(pageHeading())) return
  focusIfAble(document.getElementById(MAIN_ID)?.querySelector(TABBABLE))
}

/**
 * «Перейти до вмісту»: the first tab stop of the window, drawn only while it has keyboard focus. Enter moves focus
 * to the page's heading, past the title bar and the sidebar. The panel itself stays unfocusable: a focusable
 * `<main>` took the focus on every click on plain text, and neither the «focus is lost» rescues nor the keyboard
 * scroll worked from there. A hash href would break the hash router, so the click is handled here.
 */
export function SkipLink(): ReactElement {
  return (
    <Button
      asChild
      variant="lime"
      size="sm"
      className="no-drag fixed top-1.5 left-1/2 z-50 -translate-x-1/2 not-focus-visible:-translate-y-16"
    >
      <a
        href={`#${MAIN_ID}`}
        onClick={(e) => {
          e.preventDefault()
          focusContent()
        }}
      >
        Перейти до вмісту
      </a>
    </Button>
  )
}
