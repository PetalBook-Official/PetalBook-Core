'use client'

import { useIsMobile } from '@/hooks/use-mobile'
import { useTheme } from '@/providers/theme'
import { t } from '@/i18n'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from 'lucide-react'

// The app's notices: sonner's queue, timers, swiping and announcing, in the look of what floats here (toast.css). On a
// phone they stand under the top bar: at the bottom they would cover the bar and, on a short list, what was just made.
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme()
  const phone = useIsMobile()

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      position={phone ? 'top-center' : 'bottom-right'}
      // Away from where it stands, or aside.
      swipeDirections={phone ? ['top', 'left', 'right'] : ['bottom', 'right']}
      // Several stand one under another, each whole: capsules of different widths behind one another are a muddle.
      expand
      gap={10}
      // Sonner's own names are English.
      containerAriaLabel={t.common.notices}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" />,
      }}
      style={{ '--width': '26rem' } as React.CSSProperties}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: t.common.closeNotice,
        classNames: {
          toast: 'cn-toast',
          // 44 px to the touch, not to the eye (index.css, touch-hit).
          actionButton: 'touch-hit',
          cancelButton: 'touch-hit',
          closeButton: 'touch-hit',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
