import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const surfaces = {
  default: 'bg-card',
  balance: 'bg-amount-surface',
  reserve: 'bg-reserve-surface',
  savings: 'bg-savings-surface',
}

export function Card({ className, tone = 'default', ...props }: ComponentProps<'section'> & { tone?: keyof typeof surfaces }) {
  return <section data-slot="card" className={cn('rounded-3xl text-sm text-card-foreground', surfaces[tone], className)} {...props} />
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('grid gap-1.5 px-4 pt-4 sm:px-5 sm:pt-5', className)} {...props} />
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 data-slot="card-title" className={cn('text-lg font-bold tracking-tight leading-snug', className)} {...props} />
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('p-4 sm:p-5', className)} {...props} />
}
