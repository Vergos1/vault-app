import { describe, expect, it } from 'vitest'
import { nearestShift } from '@/lib/ui/reveal'

describe('nearestShift: how far a scroller moves to show an element by its nearest edge', () => {
  it('does not move while the element is inside the box', () => {
    expect(nearestShift(10, 30, 0, 100)).toBe(0)
    expect(nearestShift(0, 100, 0, 100)).toBe(0)
  })

  it('scrolls back to an element above the box, forward to one below', () => {
    expect(nearestShift(-20, 0, 0, 100)).toBe(-20)
    expect(nearestShift(90, 130, 0, 100)).toBe(30)
  })

  it('an element longer than the box shows its nearest edge and stays when it already covers the box', () => {
    expect(nearestShift(40, 260, 0, 100)).toBe(40)
    expect(nearestShift(-260, -40, 0, 100)).toBe(-140)
    expect(nearestShift(-10, 120, 0, 100)).toBe(0)
  })
})
