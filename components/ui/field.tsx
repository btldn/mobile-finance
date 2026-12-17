import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Field({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="field" className={cn('grid min-w-0 gap-1.5 text-sm', className)} {...props} />
}

export function FieldLabel({ className, ...props }: ComponentProps<'label'>) {
  return <label data-slot="field-label" className={cn('font-medium', className)} {...props} />
}

export function FieldError({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="field-error" role="alert" className={cn('text-sm text-destructive', className)} {...props} />
}
