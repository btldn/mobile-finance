'use client'

import type { ComponentProps } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { DayPicker } from 'react-day-picker'
import { cn } from '@/lib/utils'

const navigationButton = 'grid size-9 place-items-center rounded-md hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 aria-disabled:opacity-40 aria-disabled:hover:bg-transparent'
const chevrons = { down: ChevronDown, left: ChevronLeft, right: ChevronRight, up: ChevronUp }

export function Calendar({ className, classNames, ...props }: ComponentProps<typeof DayPicker>) {
  const around = props.navLayout === 'around'
  return <DayPicker showOutsideDays className={cn('text-sm', className)}
    components={{ Chevron: ({ orientation = 'left', className }) => {
      const Icon = chevrons[orientation]
      return <Icon className={cn('size-4', className)} aria-hidden />
    } }}
    classNames={{
      months: 'relative',
      month: around ? 'relative' : '',
      month_caption: 'flex h-9 items-center justify-center px-9 font-medium capitalize',
      nav: 'absolute inset-x-0 top-0 flex justify-between',
      button_previous: cn(navigationButton, around && 'absolute start-0 top-0'),
      button_next: cn(navigationButton, around && 'absolute end-0 top-0'),
      dropdowns: 'flex items-center gap-1',
      dropdown_root: 'relative rounded-md bg-muted px-1.5 py-1 focus-within:outline-2 focus-within:outline-ring',
      dropdown: 'absolute inset-0 w-full cursor-pointer opacity-0',
      caption_label: 'inline-flex items-center gap-1',
      month_grid: 'mt-2 w-full border-collapse',
      weekday: 'h-8 text-xs font-normal text-muted-foreground',
      day: 'group/day p-0 text-center',
      day_button: 'size-9 rounded-md hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-40 disabled:hover:bg-transparent group-data-[selected=true]/day:bg-primary group-data-[selected=true]/day:text-primary-foreground',
      today: 'font-bold',
      outside: 'text-muted-foreground',
      ...classNames,
    }} {...props} />
}
