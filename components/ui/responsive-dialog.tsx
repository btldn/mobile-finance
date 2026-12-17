'use client'

import { useRef, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { Button } from './button'

export function ResponsiveDialog({ open, onClose, title, description, busy, children }: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  busy?: boolean
  children: ReactNode
}) {
  const trigger = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  return <Dialog.Root open={open} onOpenChange={(next) => { if (!next && !busy) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay fixed inset-0 z-40 bg-foreground/30 backdrop-blur-xs" />
      <Dialog.Content
        className="responsive-dialog fixed z-50 overflow-y-auto overscroll-contain bg-card/95 text-card-foreground shadow-xl backdrop-blur-xl outline-none"
        {...(description ? {} : { 'aria-describedby': undefined })}
        onOpenAutoFocus={(event) => {
          trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          event.preventDefault()
          heading.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        }}>
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border md:hidden" aria-hidden />
        <div className="mb-4 flex items-center justify-between gap-3">
          <Dialog.Title ref={heading} tabIndex={-1} className="text-xl tracking-tight font-bold outline-none">{title}</Dialog.Title>
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" aria-label="Закрыть окно" disabled={busy}><X /></Button>
          </Dialog.Close>
        </div>
        {description && <Dialog.Description className="mb-4 text-sm text-muted-foreground">{description}</Dialog.Description>}
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
