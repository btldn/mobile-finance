import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Progress({ value, max, className, ...props }: Omit<ComponentProps<'progress'>, 'value' | 'max'> & {
  value: number
  max: number
}) {
  if (max <= 0) return null

  return <progress data-slot="progress" value={Math.min(value, max)} max={max} className={cn(
    'block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:rounded-full',
    value > max ? '[&::-webkit-progress-value]:bg-destructive [&::-moz-progress-bar]:bg-destructive'
      : value >= max * 0.8 ? '[&::-webkit-progress-value]:bg-warning [&::-moz-progress-bar]:bg-warning'
      : '[&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary',
    className,
  )} {...props} />
}
