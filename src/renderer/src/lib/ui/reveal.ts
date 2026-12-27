/**
 * Keeps an element in view inside its nearest scroller, by the app itself (the active section of the sidebar, the
 * current tab of a hub) — `scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' })` without
 * its side effect. Chromium moves the sequential-focus starting point to the element it scrolls to, so the next Tab
 * from <body> started after it: the first Tab of a fresh window went to the item after the active section, past
 * «Перейти до вмісту» and the whole title bar. A jump the person asked for (a section of the guide, a found line)
 * keeps `scrollIntoView`: there the next Tab should start from the place they jumped to.
 */

const px = (value: string): number => Number.parseFloat(value) || 0

/** The nearest ancestor that scrolls along either axis. */
function scrollerOf(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p)
    if (/auto|scroll/.test(overflowX + overflowY)) return p
  }
  return null
}

/**
 * How far the scroller moves along one axis so that [from, to] (the element with its scroll-margin) lies inside
 * [start, end] (the scroller's box without its scroll-padding); 0 while it already does. An element longer than the
 * box shows its nearest edge, like `nearest`.
 */
export function nearestShift(from: number, to: number, start: number, end: number): number {
  if (from >= start && to <= end) return 0
  if (from < start && to > end) return 0
  const toStart = from - start
  const toEnd = to - end
  return Math.abs(toStart) < Math.abs(toEnd) ? toStart : toEnd
}

export function revealQuietly(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement) || !el.isConnected) return
  const box = scrollerOf(el)
  if (!box) return
  const e = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  const es = getComputedStyle(el)
  const bs = getComputedStyle(box)
  const top = b.top + box.clientTop
  const left = b.left + box.clientLeft
  const dy = nearestShift(
    e.top - px(es.scrollMarginTop),
    e.bottom + px(es.scrollMarginBottom),
    top + px(bs.scrollPaddingTop),
    top + box.clientHeight - px(bs.scrollPaddingBottom)
  )
  const dx = nearestShift(
    e.left - px(es.scrollMarginLeft),
    e.right + px(es.scrollMarginRight),
    left + px(bs.scrollPaddingLeft),
    left + box.clientWidth - px(bs.scrollPaddingRight)
  )
  if (dy) box.scrollTop += dy
  if (dx) box.scrollLeft += dx
}
