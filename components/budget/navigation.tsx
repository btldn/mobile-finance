import { Glass } from 'glisse'
import { ChevronLeft, ChevronRight, House, List, Wallet, PieChart, Settings, Utensils } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { Button } from '@/components/ui/button'
import { formatMonth, shiftMonth } from '@/lib/budget'
import { cn } from '@/lib/utils'

export const sections = {
  home: { label: 'Главная', icon: House },
  operations: { label: 'Операции', icon: List },
  food: { label: 'Еда', icon: Utensils },
  budget: { label: 'Бюджет', icon: PieChart },
  settings: { label: 'Настройки', icon: Settings },
}
export type Section = keyof typeof sections
export const sectionKeys = Object.keys(sections) as Section[]
export type ScreenDirection = 'forward' | 'back'

export function ScreenHeading({ title, previousTitle, headingRef, onBack, busy, action }: {
  title: string
  previousTitle?: string | null
  headingRef?: Ref<HTMLHeadingElement>
  onBack?: () => void
  busy?: boolean
  action?: ReactNode
}) {
  return <div className="mb-4 grid min-h-11 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-start gap-1 sm:mb-5">
    {onBack && <Button variant="ghost" size="icon" className="col-start-1 row-start-1" disabled={busy}
      aria-label="Назад к настройкам" onClick={onBack}>
      <ChevronLeft aria-hidden />
    </Button>}
    <h1 ref={headingRef} tabIndex={-1}
      className="relative col-start-2 row-start-1 py-1.5 text-center text-2xl font-bold tracking-tight outline-none">
      <span key={title} className="block" data-screen-title={previousTitle !== undefined ? 'enter' : undefined}>{title}</span>
      {previousTitle && <span key={`exit-${previousTitle}`} aria-hidden
        className="pointer-events-none absolute inset-x-0 top-1.5 opacity-0" data-screen-title="exit">
        {previousTitle}
      </span>}
    </h1>
    {action && <div className="col-start-3 row-start-1">{action}</div>}
  </div>
}

export function Sidebar({ active, onChange }: {
  active: Section
  onChange: (section: Section) => void
}) {
  return <nav aria-label="Основное меню"
    className="sticky top-0 hidden h-dvh flex-col gap-3 overflow-y-auto px-3 pt-8 pb-6 md:flex lg:px-5">
    <div className="mb-5 flex min-h-11 items-center justify-center gap-2 font-bold tracking-tight lg:justify-start lg:pl-3 lg:text-lg">
      <Wallet className="size-6" aria-hidden />
      <span className="hidden lg:inline">Личный бюджет</span>
    </div>
    {sectionKeys.map((key) => {
      const { label, icon: Icon } = sections[key]
      return <Button key={key} variant="ghost" onClick={() => onChange(key)}
        aria-current={active === key ? 'page' : undefined} aria-label={label} title={label}
        className={cn('min-h-12 gap-3 px-0 hover:bg-card lg:justify-start lg:px-3 lg:text-base [&_svg]:size-5',
          active === key ? 'font-bold text-foreground max-lg:bg-accent' : 'text-muted-foreground hover:text-foreground')}>
        <Icon aria-hidden strokeWidth={active === key ? 2.5 : 1.75} /><span className="hidden lg:inline">{label}</span>
      </Button>
    })}
  </nav>
}

export function BottomNav({ active, onChange, indicatorRef }: {
  active: Section
  onChange: (section: Section) => void
  indicatorRef?: Ref<HTMLSpanElement>
}) {
  return <nav aria-label="Основное меню" className="bottom-nav md:hidden pointer-events-none fixed inset-x-0 bottom-0 z-20">
    <Glass variant="regular" className="nav-glass pointer-events-auto mx-auto max-w-lg select-none rounded-full p-1">
      <div className="relative grid" style={{ gridTemplateColumns: `repeat(${sectionKeys.length}, minmax(0, 1fr))` }}>
        <span ref={indicatorRef} aria-hidden className="nav-indicator pointer-events-none absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${100 / sectionKeys.length}%`, transform: `translateX(${sectionKeys.indexOf(active) * 100}%)` }} />
        {sectionKeys.map((key) => {
          const { label, icon: Icon } = sections[key]
          return <button type="button" key={key} aria-current={key === active ? 'page' : undefined} onClick={() => onChange(key)}
            className={cn('relative grid min-h-14 place-content-center justify-items-center gap-0.5 rounded-full text-[clamp(9px,2.9vw,12px)] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              key === active ? 'text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}>
            <Icon className="size-5" aria-hidden />{label}
          </button>
        })}
      </div>
    </Glass>
  </nav>
}

export function MonthPicker({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  return <Glass className="month-glass mx-auto inline-flex items-center gap-1 rounded-full">
    <Button variant="ghost" size="icon" aria-label="Предыдущий месяц" disabled={month <= '1900-01'}
      onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft /></Button>
    <span className="min-w-25 text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">{formatMonth(month)}</span>
    <Button variant="ghost" size="icon" aria-label="Следующий месяц" disabled={month >= '2199-12'}
      onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight /></Button>
  </Glass>
}
