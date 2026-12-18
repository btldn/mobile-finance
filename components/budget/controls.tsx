import type { ComponentProps, ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { moneyInput } from '@/lib/budget'

export { NativeSelect as Select } from '@/components/ui/native-select'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}{children}</label>
}

export function MoneyInput({ amount = 0, className, ...props }: Omit<ComponentProps<typeof Input>, 'defaultValue'> & { amount?: number }) {
  return <Input className={cn("font-semibold tabular-nums", className)} inputMode="decimal"
    defaultValue={props.value === undefined ? moneyInput(amount) : undefined} maxLength={12} required {...props} />
}

export function Notice({ children, error = false, success = false }: { children: ReactNode; error?: boolean; success?: boolean }) {
  return <p role={error ? 'alert' : 'status'} className={cn(
    'wrap-anywhere rounded-2xl border px-4 py-3 text-sm font-medium', error ? 'border-destructive/25 bg-destructive/5 text-destructive' :
      success ? 'border-success/20 bg-success-surface text-success' :
      'border-border bg-muted text-muted-foreground',
  )}>{children}</p>
}
