import icon from '@/assets/icon.svg?inline'

// The mark of PetalBook, as the sidebars show it. One asset, one size, so every header agrees.
export function Logo({ className = 'size-6 rounded-md' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={className} />
}

// The mark where it stands large and by itself, with its light and shadows (the small one is flat). It is part of the
// code: it is shown when nothing can be fetched.
export function LargeLogo({ className }: { className?: string }) {
  return <img src={icon} alt="" className={className} />
}
