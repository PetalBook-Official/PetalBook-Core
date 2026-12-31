import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Quietly, SendFeedbackButton } from '@/components/feedback/SendFeedbackButton'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { ErrorState } from '@/components/common'
import { connection } from '@/api/exchange'
import { tcn } from '@/i18n/connection'
import { env, isChunkLoadError, recoverIfGone, type Fate } from '@/lib/staleChunk'

interface State {
  error: Error | null
  // Of a chunk that could not be read: what becomes of it, once that is known (lib/staleChunk).
  fate?: Fate
}

// A crash in one page must not blank the sidebar, and above all must not
// throw away an editor session that still holds unsaved text.
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }
  static getDerivedStateFromError(error: Error): State {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    if (isChunkLoadError(error))
      void recoverIfGone().then((fate) => {
        if (this.state.error !== error) return
        this.setState({ fate })
        if (fate !== 'away') return
        this.offBack?.()
        this.offBack = connection.onBack(this.again)
      })
  }
  componentWillUnmount() {
    this.offBack?.()
  }
  private offBack?: () => void
  private again = () => {
    this.offBack?.()
    this.setState({ error: null, fate: undefined })
  }
  render() {
    if (!this.state.error) return this.props.children
    if (isChunkLoadError(this.state.error)) {
      const { fate } = this.state
      if (fate === 'away') return <ErrorState place="list" message={tcn.part} error={null} onRetry={this.again} />
      if (fate !== 'missing') return <span hidden data-slot="crash" />
      return (
        <div data-slot="crash" className="flex flex-col items-center gap-3 py-24 text-center">
          <p className="text-sm text-muted-foreground">{t.errors.updated}</p>
          <Button variant="outline" size="sm" onClick={() => env.reload()}>
            {t.errors.reloadPage}
          </Button>
        </div>
      )
    }
    return (
      <div data-slot="crash" className="flex flex-col items-center gap-3 py-24 text-center">
        <p className="text-sm text-muted-foreground select-text">
          {t.fmt.labeled(t.errors.unknown, this.state.error.message)}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
            {t.list.retry}
          </Button>
          <Quietly>
            <SendFeedbackButton />
          </Quietly>
        </div>
      </div>
    )
  }
}
