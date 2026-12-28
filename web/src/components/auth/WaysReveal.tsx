import { Component, createContext, createRef, useContext, type ReactNode, type RefObject } from 'react'
import { Reveal } from '@/components/ui/motion'
import { ROOM } from '@/lib/motion'
import { holdAuthPlace, type PlaceHold } from '@/lib/stillPage'

// The card's page and its step, from AuthLayout.
export const AuthPlace = createContext<{ shell: RefObject<HTMLElement | null>; step?: string } | null>(null)

// What every "More ways to sign in" opens (docs/design/motion.md, "Steps"): a Reveal whose rows open under the button
// that was pressed, which stays where it is (holdAuthPlace). The button stands before it in the card and says
// `aria-expanded`.
export function WaysReveal(props: { open: boolean; className?: string; children: ReactNode }) {
  const place = useContext(AuthPlace)
  return <Held {...props} shell={place?.shell} step={place?.step} />
}

class Held extends Component<{
  open: boolean
  className?: string
  children: ReactNode
  shell?: RefObject<HTMLElement | null>
  step?: string
}> {
  private content = createRef<HTMLDivElement>()
  private hold: PlaceHold | null = null

  // Before the rows are in the page: the room above is measured as it is.
  getSnapshotBeforeUpdate(prev: { open: boolean; step?: string }) {
    const shell = this.props.shell?.current
    if (this.props.open && !prev.open && prev.step === this.props.step && shell) this.hold ??= holdAuthPlace(shell)
    return null
  }

  // After the Reveal has started its motion, and before the card's step is measured (ui/motion, Steps).
  componentDidUpdate(prev: { open: boolean; step?: string }) {
    if (prev.step !== this.props.step) return this.drop()
    const { hold } = this
    if (!hold || prev.open === this.props.open) return
    // Not there when it closed with no motion.
    const content = this.content.current
    const reveal = content?.closest<HTMLElement>('[data-slot="reveal"]')
    const motion = reveal?.getAnimations?.().find((a) => a.id === ROOM) ?? null
    if (!this.props.open) return hold.close(motion, () => (this.hold = null))
    if (!content || !reveal) return
    // The rows are laid out whole while their room opens; only the gap above them is still to come.
    const end = content.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(reveal).marginTop) || 0)
    const button = [...(this.props.shell?.current?.querySelectorAll('[aria-expanded="true"]') ?? [])]
      .filter((b) => b.compareDocumentPosition(reveal) & Node.DOCUMENT_POSITION_FOLLOWING)
      .pop()
    hold.open(end, button?.getBoundingClientRect().top ?? end, motion)
  }

  componentWillUnmount() {
    this.drop()
  }

  private drop() {
    this.hold?.release()
    this.hold = null
  }

  render() {
    return (
      <Reveal open={this.props.open}>
        <div ref={this.content} className={this.props.className}>
          {this.props.children}
        </div>
      </Reveal>
    )
  }
}
