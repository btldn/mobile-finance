'use client'

import { useRef, type PointerEvent, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { Button } from './button'

export function ResponsiveDialog({ open, onClose, title, description, busy, tall, headerAction, children }: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  busy?: boolean
  tall?: boolean
  headerAction?: ReactNode
  children: ReactNode
}) {
  const trigger = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; start: number } | null>(null)

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId || !panel.current) return
    drag.current = null
    delete panel.current.dataset.dragging
    if (event.type === 'pointerup' && !busy && event.clientY - current.start >= 72) {
      onClose()
    }
    panel.current.style.removeProperty('--drag-y')
  }

  return <Dialog.Root open={open} onOpenChange={(next) => { if (!next && !busy) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay fixed inset-0 z-40 bg-foreground/30 backdrop-blur-xs" />
      <Dialog.Content
        ref={panel}
        data-tall={tall || undefined}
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
        <div aria-hidden className="relative mx-auto -mt-3 -mb-3 flex h-9 w-32 shrink-0 touch-none select-none items-center justify-center md:hidden"
          onPointerDown={(event) => {
            if (busy || !event.isPrimary || event.button !== 0 || !panel.current) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { id: event.pointerId, start: event.clientY }
            panel.current.dataset.dragging = ''
          }}
          onPointerMove={(event) => {
            if (drag.current?.id !== event.pointerId) return
            const distance = Math.max(0, event.clientY - drag.current.start)
            panel.current?.style.setProperty('--drag-y', `${distance}px`)
          }}
          onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}>
          <div className="h-1 w-9 rounded-full bg-border" />
        </div>
        <div className="mb-4 flex items-center justify-between gap-1">
          <Dialog.Title ref={heading} tabIndex={-1} className="mr-auto text-xl tracking-tight font-bold outline-none">{title}</Dialog.Title>
          {headerAction}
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
