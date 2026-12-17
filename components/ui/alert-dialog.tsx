'use client'

import type { ComponentProps } from 'react'
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'
import { cn } from '@/lib/utils'

export const AlertDialog = AlertDialogPrimitive.Root
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger
export const AlertDialogCancel = AlertDialogPrimitive.Cancel

export function AlertDialogContent({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Content>) {
  return <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Overlay data-slot="alert-dialog-overlay" className="dialog-overlay fixed inset-0 z-60 bg-foreground/30 backdrop-blur-xs" />
    <AlertDialogPrimitive.Content data-slot="alert-dialog-content" className={cn(
      'fixed inset-x-4 top-1/2 z-70 mx-auto grid max-h-[calc(100dvh-2rem)] max-w-sm -translate-y-1/2 gap-4 overflow-y-auto rounded-3xl bg-card p-5 text-card-foreground shadow-xl outline-none',
      className,
    )} {...props} />
  </AlertDialogPrimitive.Portal>
}

export function AlertDialogTitle({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title data-slot="alert-dialog-title" className={cn('text-xl font-bold tracking-tight', className)} {...props} />
}

export function AlertDialogDescription({ className, ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return <AlertDialogPrimitive.Description data-slot="alert-dialog-description" className={cn('text-sm text-muted-foreground', className)} {...props} />
}

export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-footer" className={cn('grid gap-2 sm:flex sm:flex-wrap sm:justify-end', className)} {...props} />
}
