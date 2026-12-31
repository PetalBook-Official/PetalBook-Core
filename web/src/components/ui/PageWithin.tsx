import { Component, createRef } from 'react'
import { PHONE, prepareSlide, startSlide } from '@/components/ui/slide'
import { drawnNow } from '@/lib/swiped'

// What takes the place of a page without an address of its own (the history of a document, a plan of the administration):
// on a phone it comes and goes as every page does (ui/slide), begins at its top, and leaves the page as far down as it was.
// It stands in the page, before what changes with `open`, and draws nothing.
export class PageWithin extends Component<{ open: boolean }> {
  private at = createRef<HTMLSpanElement>()
  private y = 0
  private main = () => this.at.current?.closest('main') ?? null

  getSnapshotBeforeUpdate(prev: { open: boolean }): number | null {
    const { open } = this.props
    if (prev.open === open || !window.matchMedia(PHONE).matches) return null
    // (A swipe that the browser has drawn, or may have, is not drawn again.)
    if (drawnNow() === false) prepareSlide(this.main(), !open)
    if (!open) return this.y
    this.y = window.scrollY
    return 0
  }
  componentDidUpdate(_: unknown, __: unknown, top: number | null) {
    if (top === null) return
    if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' })
    startSlide(this.main())
  }
  render() {
    return <span ref={this.at} hidden />
  }
}
