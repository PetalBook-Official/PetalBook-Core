import { Component, useState, type ReactNode } from 'react'
import { MessageSquareText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tfb } from '@/i18n/feedback'
import { onButton } from '@/i18n/menuWords'
import { FeedbackDialog, useFeedbackAvailable } from './FeedbackDialog'

// "Send feedback" on a page that says something went wrong (the crash page, a page that is not there): the button and
// its dialog, shown only where feedback is offered.
export function SendFeedbackButton() {
  const [open, setOpen] = useState(false)
  const available = useFeedbackAvailable()
  if (!available) return null
  return (
    <>
      <Button variant="outline" size="sm" className="pb-fade" onClick={() => setOpen(true)} data-slot="send-feedback">
        <MessageSquareText aria-hidden="true" />
        {onButton(tfb.menu)}
      </Button>
      <FeedbackDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

// What a failure page shows beside its own message must not fail with it: without the providers it needs (the page
// crashed above them) or on any error of its own, it shows nothing.
export class Quietly extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
