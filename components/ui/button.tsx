import * as React from 'react'
import { LoaderCircle } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-transparent px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        soft: 'bg-accent text-accent-foreground hover:bg-accent/80',
        outline: 'border-border bg-background hover:bg-muted',
        ghost: 'hover:bg-muted',
        destructive: 'text-destructive hover:bg-destructive/10',
        'destructive-solid': 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
      },
      size: { hero: 'min-h-12 w-full text-lg font-bold [&_svg]:size-5', default: '', icon: 'w-11 px-0' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export function Button({ className, variant, size, asChild, type, loading, children, ...props }: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean; loading?: boolean }) {
  const Component = asChild ? Slot : 'button'
  return <Component data-slot="button" className={cn(buttonVariants({ variant, size }), className)}
    type={asChild ? undefined : (type ?? 'button')} {...props}
    disabled={loading || props.disabled} aria-busy={loading || undefined}>
    {loading && !asChild ? <><span className="loading-delay"><LoaderCircle aria-hidden className="motion-safe:animate-spin" /></span>{children}</> : children}
  </Component>
}
