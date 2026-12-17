import type { ComponentProps } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { controlClass } from './input'

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <span data-slot="native-select-wrapper" className="relative block min-w-0">
    <select data-slot="native-select" className={cn(controlClass, 'appearance-none pr-9', className)} {...props} />
    <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
  </span>
}
