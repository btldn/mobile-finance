import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const controlClass = 'min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-input px-4 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:border-destructive disabled:opacity-60 md:text-sm'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(controlClass, className)} {...props} />
}
