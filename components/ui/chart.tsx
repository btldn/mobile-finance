'use client'

import type { ComponentProps } from 'react'
import { ResponsiveContainer } from 'recharts'
import { cn } from '@/lib/utils'

export function ChartContainer({ className, children, ...props }: ComponentProps<'div'> & {
  children: ComponentProps<typeof ResponsiveContainer>['children']
}) {
  return <div data-slot="chart" className={cn('flex aspect-square justify-center text-xs', className)} {...props}>
    <ResponsiveContainer initialDimension={{ width: 200, height: 200 }}>
      {children}
    </ResponsiveContainer>
  </div>
}
