import { useState } from 'react'
import { CategoryIcon, Disclosure, StatusBadge } from './presentation'
import { Illustration } from '@/components/ui/illustration'
import { OperationList } from './operations'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronRight, House, PiggyBank, Plus, ReceiptText, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { dashboard, payoutGroups, eventsForMonth, formatDay, isExpense, money, payoutLimitsForMonth, scheduledDate, setSavingsSkipped, type Budget, type Operation } from '@/lib/budget'
import { createId } from '@/lib/client'
import { MonthPicker, useMonthTransition } from './navigation'

type Event = ReturnType<typeof eventsForMonth>[number]

const quickActions = [
  { kind: 'expense', label: 'Расход', icon: ArrowUpRight, tone: 'bg-expense-surface' },
  { kind: 'income', label: 'Доход', icon: ArrowDownLeft, tone: 'bg-success-surface' },
  { kind: 'savings', label: 'В накопления', icon: PiggyBank, tone: 'bg-savings-surface' },
  { kind: 'reserve', label: 'В резерв', icon: House, tone: 'bg-reserve-surface' },
] as const

const signedMoney = (amount: number) => (amount > 0 ? '+' : '') + money(amount)
const dayPlural = new Intl.PluralRules('ru-RU')

const eventIcons = { income: ArrowDownLeft, expense: ReceiptText, reserve: Wallet, savings: PiggyBank, rent: House }

const payoutStyles = {
  income: { image: 'purse', color: 'bg-amount-surface' },
  reserve: { image: 'house', color: 'bg-reserve-surface' },
  savings: { image: 'savings', color: 'bg-savings-surface' },
  expense: { image: 'bill', color: 'bg-expense-surface' },
  rent: { image: 'house', color: 'bg-expense-surface' },
  available: { image: 'income', color: 'bg-success-surface' },
} as const

export function Dashboard({ receiptOperationIds, onOpenReceipt, budget, today, month, setMonth, editable, onAll, onAdd, onEvent, onSave }: {
  receiptOperationIds?: string[]
  onOpenReceipt: (operation: Operation) => void
  onSave: (budget: Budget) => Promise<void>
  budget: Budget
  today: string
  month: string
  setMonth: (month: string) => void
  editable: boolean
  onAll: () => void
  onAdd: (kind?: Operation['kind']) => void
  onEvent: (event: Event) => void
}) {
  const [selectedDashboardMonth, setDashboardMonth] = useState<string>()
  const [savingPayout, setSavingPayout] = useState<string>()
  const [savingsError, setSavingsError] = useState('')
  async function changeSavings(payout: Event, skip: boolean) {
    if (!editable || !payout.operation) return
    setSavingPayout(payout.operation.id)
    setSavingsError('')
    try {
      await onSave(setSavingsSkipped(budget, payout.operation.id, skip))
    } catch (error) {
      setSavingsError(error instanceof Error ? error.message : 'Не удалось сохранить решение по накоплениям.')
    } finally {
      setSavingPayout(undefined)
    }
  }

  function skippedNotice(payout: Event, inPlan = false) {
    if (!payout.operation?.event?.skipSavings) return null
    return <div className={inPlan
      ? 'flex flex-wrap items-center justify-between gap-x-2 rounded-xl bg-muted px-3 text-[13px] [&>span]:py-1.5'
      : 'flex flex-wrap items-center justify-between gap-x-2 text-sm'}>
      <span>Накопления пропущены</span>
      <Button variant="ghost" className={inPlan ? 'px-0 text-[13px] underline underline-offset-4' : undefined}
        loading={savingPayout === payout.operation.id} disabled={!editable} onClick={() => changeSavings(payout, false)}>Отменить пропуск</Button>
    </div>
  }
  const [selectedPayoutMonth, setPayoutMonth] = useState<string>()
  const todayMonth = today.slice(0, 7)
  const home = useMonthTransition(selectedDashboardMonth ?? todayMonth, setDashboardMonth)
  const dashboardMonth = home.visibleMonth
  const dashboardDate = dashboardMonth === todayMonth ? today
    : scheduledDate(dashboardMonth, dashboardMonth < todayMonth ? 31 : 1)
  const summary = dashboard(budget, dashboardDate)
  const payouts = useMonthTransition(selectedPayoutMonth ?? month, setPayoutMonth)
  const payoutMonth = payouts.visibleMonth
  const events = new Map(eventsForMonth(budget, payoutMonth).map((event) => [event.template.id, event]))
  const limits = payoutLimitsForMonth(budget, payoutMonth)
  const monthlyRent = events.get('rent')!
  const leave = [...events.values()].filter(e => e.template.id.startsWith('leave-'))
  const showEvent = (event: Event) => !budget.forecast || !!event.operation || event.template.amount > 0

  const { income, group, nextPayoutName, actions, pending, optional, distributed } = summary
  const completed = [income, ...actions].filter(({ operation }) => operation)
  const allocating = !!income.operation && !distributed
  const emptyPlan = allocating && !actions.length && !pending.length
  const payoutLabel = group.id === 'salary' ? 'Записать зарплату' : 'Записать аванс'
  const checklist = emptyPlan ? optional : pending
  const current = allocating ? checklist[0] : income
  const actionTitle = allocating ? current.template.name : payoutLabel
  const actionLabel = !current.template.amount || !allocating ? 'Внести сумму'
    : isExpense(current.template.kind) ? 'Записать оплату' : 'Записать перевод'
  const { image, color } = payoutStyles[distributed ? 'available' : current.template.kind]
  const spendingAmount = money(Math.max(0, summary.available))
  const planSize = completed.length + pending.length + (income.operation ? 0 : 1)
  // Обе даты в формате YYYY-MM-DD. День следующей выплаты уже относится к новому периоду.
  const days = (Date.parse(summary.period.end) - Date.parse(dashboardDate)) / 86_400_000
  const plural = dayPlural.select(days)
  const dayLabel = plural === 'one' ? 'день' : plural === 'few' ? 'дня' : 'дней'
  const spendingPeriod = (
    <span className="block text-xs text-muted-foreground">
      До {nextPayoutName} · <time className="whitespace-nowrap" dateTime={summary.period.end}>{formatDay(summary.period.end)}</time>
      {days > 0 && <span className="whitespace-nowrap"> · {days} {dayLabel}</span>}
    </span>
  )
  const dailyBudget = summary.available < 0
      ? <span className="block font-medium text-destructive">Не хватает {money(-summary.available)}</span>
      : days > 0 && <span className={distributed
          ? 'mt-1 block font-semibold text-foreground tabular-nums'
          : 'font-semibold text-success tabular-nums'}>
          ≈ {money(Math.round(summary.available / days))} в день
        </span>

  const wideAmount = distributed && spendingAmount.length > 9
  const showFreeFunds = allocating && (
    completed.some(({ template }) => template.kind === 'reserve') ||
    (current.template.kind === 'rent' && summary.reserved >= current.template.amount)
  )
  const funds = [
    { tone: 'savings', icon: 'savings', label: 'Накопления', value: money(summary.savings), showBudget: false },
    {
      tone: 'reserve',
      showBudget: showFreeFunds,
      icon: showFreeFunds ? 'income' : 'reserve',
      label: showFreeFunds ? 'Свободные' : 'Резерв на аренду',
      value: showFreeFunds ? spendingAmount : money(summary.reserved),
    },
  ] as const
  const remaining = allocating ? checklist.slice(1) : checklist
  const payoutDetails = (
    <Card className="month-height month-fade min-w-0 lg:self-stretch">
      <CardContent className="grid grid-cols-1 gap-2 lg:has-[>div:first-child>details]:py-2">
        {completed.length > 0 && <section className="not-first:pt-2" aria-labelledby="completed-payout-heading">
          <h3 id="completed-payout-heading" className="mb-1 text-xl font-bold tracking-tight">Выполнено</h3>
          <EventList categories={budget.categories} events={completed} today={today} editable={editable} onEvent={onEvent} />
        </section>}
        {skippedNotice(income, true)}
        {income.operation && optional.length > 0 && !emptyPlan && <Disclosure title="Добавить вне плана">
          <EventList categories={budget.categories} events={optional} today={today} editable={editable} onEvent={onEvent} />
        </Disclosure>}
        <div className="grid grid-cols-1 gap-1 lg:first:has-[>details]:gap-0">
          {emptyPlan
            ? <p>Остаток до распределения · {money(summary.spendable)}</p>
            : <AvailableBreakdown summary={summary} />}
          <PayoutReconciliation income={income} actions={actions} distributed={distributed} />
        </div>
      </CardContent>
    </Card>
  )

  return <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
    <div role="group" aria-label="Месяц на главной" className="flex min-w-0 items-center gap-1 max-lg:-order-3 lg:col-span-2">
      <MonthPicker large {...home.picker} />
    </div>
    <div {...home.region} className="contents" inert={home.leaving}>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:col-span-2 lg:gap-4">
        <Card className={`dashboard-balance month-height month-fade min-w-0 p-4 sm:p-5 lg:p-6 ${color}`} aria-labelledby="current-payout-heading">
          {!distributed && (
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">План действий</h2>
                {!emptyPlan && <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                  <span className="sr-only">Выполнено </span>{completed.length} из {planSize}
                </span>}
              </div>
              {!emptyPlan && <div className="mb-1 flex gap-1" aria-hidden>
                {Array.from({ length: planSize }, (_, index) =>
                  <span key={index} className={`h-1.5 flex-1 rounded-full ${index < completed.length ? 'bg-success' : 'bg-border'}`} />)}
              </div>}
            </div>
          )}
          <div className="lg:flex lg:items-center lg:justify-between lg:gap-4">
            <CardHeader className="relative min-h-32 content-center gap-1 p-0 sm:p-0 lg:min-h-28 lg:min-w-0 lg:flex-1 lg:[container-type:inline-size]">
              {!wideAmount && <Illustration name={image} className="absolute top-1/2 right-0 size-[min(30vw,8rem)] -translate-y-1/2 lg:right-3 lg:size-28" />}
              <div className={wideAmount ? "grid gap-1" : "relative grid w-[65%] gap-1"}>
                <p id="current-payout-label" className={distributed ? "font-semibold" : "sr-only"}>{distributed ? 'Доступно' : group.title}</p>
                <CardTitle id="current-payout-heading" aria-live="polite" aria-describedby="current-payout-label"
                  className={`font-extrabold wrap-anywhere leading-tight tracking-tight ${distributed
                    ? spendingAmount.length > 12 ? 'text-[clamp(1.375rem,7.8vw,2.5rem)] tabular-nums'
                      : 'text-[length:var(--font-size-amount)] lg:text-[clamp(2rem,10cqw,3rem)] tabular-nums'
                    : 'text-[length:var(--font-size-action)]'}`}>
                  <span key={distributed ? spendingAmount : current.template.id} className="balance-value block">
                    {distributed ? spendingAmount : actionTitle}
                  </span>
                </CardTitle>
                {distributed ? <p className="text-sm wrap-anywhere">{spendingPeriod}{dailyBudget}</p> : <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-muted-foreground">
                  {current.template.amount > 0 ? <>
                    <span className="sr-only">По плану</span>
                    <strong className={`basis-full wrap-anywhere text-xl font-bold tabular-nums ${eventAmountColor(current)}`}>{eventAmount(current)}</strong>
                    <time dateTime={current.date} className="whitespace-nowrap">{formatDay(current.date)}</time>
                  </> : 'Укажи сумму вручную'}
                  {allocating && current.template.kind !== 'savings' && current.template.amount > 0 && current.date < today && <StatusBadge tone="error">Просрочено</StatusBadge>}
                </p>}
              </div>
            </CardHeader>
            <CardContent className="grid min-w-0 gap-3 p-0 pt-3 sm:p-0 sm:pt-3 lg:min-w-56 lg:pt-0">
              {allocating && current.template.kind === 'rent' && current.template.amount > 0 &&
                <RentProgress amount={current.template.amount} reserved={summary.reserved} />}
              <Button size="hero" className="min-w-0 wrap-anywhere whitespace-normal lg:px-6 lg:text-base" disabled={!editable}
                aria-describedby="current-payout-heading" onClick={() => distributed ? onAdd() : onEvent(current)}>
                {distributed ? <><Plus aria-hidden /> Записать расход</> : actionLabel}
              </Button>
              {allocating && current.template.kind === 'savings' && <Button variant="ghost" disabled={!editable}
                loading={!!savingPayout && savingPayout === income.operation?.id} onClick={() => changeSavings(income, true)}>Пропустить в этот раз</Button>}
              {savingsError && <p role="alert" className="text-sm text-destructive">{savingsError}</p>}
            </CardContent>
          </div>
          {emptyPlan && <p className="mt-3 text-muted-foreground">
            Укажи суммы вручную или задай план в разделе «Настройки» → «{budget.forecast ? 'Платежи и накопления' : 'Ручной план'}».
          </p>}
          {remaining.length > 0 && <Disclosure key={dashboardMonth} animated
            className="-mx-1 mt-3 rounded-[16px] bg-card px-3 text-card-foreground [&>div]:py-0"
            title={<><span>Далее</span><span className="ml-auto text-muted-foreground tabular-nums">{remaining.length}</span></>}>
            <EventList categories={budget.categories} upcoming events={remaining} today={today} editable={editable} onEvent={onEvent} rentReserve={summary.reserved} />
          </Disclosure>}
        </Card>
        <div className="month-height month-fade grid grid-cols-2 gap-2 sm:gap-3">
          {funds.map(({ tone, icon, label, value, showBudget }) => <Card key={tone} tone={tone} className="min-w-0">
            <CardContent className="flex flex-col gap-1 p-3 sm:p-4">
              <div className="flex min-h-8 items-center gap-1.5">
                <Illustration name={icon} className="size-6 min-[360px]:size-8 sm:size-10" />
                <h3 className="min-w-0 wrap-anywhere text-xs font-semibold sm:text-sm">{label}</h3>
              </div>
              <strong className={`wrap-anywhere font-extrabold tracking-tight tabular-nums sm:text-2xl ${value.length > 10 ? 'text-base min-[380px]:text-lg' : 'text-xl'}`}>{value}</strong>
              {showBudget && <div className="grid grid-cols-1 gap-1 wrap-anywhere text-xs sm:text-sm">{dailyBudget}{spendingPeriod}</div>}
            </CardContent>
          </Card>)}
        </div>
      </div>
      <section aria-label="Быстрые действия"
        className={`month-fade hidden lg:col-span-2 lg:grid lg:gap-3 ${distributed ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
        {quickActions.filter(({ kind }) => !distributed || kind !== 'expense').map(({ kind, label, icon: Icon, tone }) =>
          <Button key={kind} variant="ghost" className="min-h-16 justify-start gap-2 rounded-2xl bg-card hover:bg-accent"
            disabled={!editable} onClick={() => onAdd(kind)}>
            <span className={`grid size-9 place-items-center rounded-full ${tone}`}><Icon aria-hidden /></span>
            {label}
          </Button>)}
      </section>
      {payoutDetails}
      <section aria-labelledby="recent-heading" className="min-w-0 lg:self-stretch lg:rounded-3xl lg:bg-card lg:px-5 lg:py-2">
        <div className="flex items-center justify-between">
          <h2 id="recent-heading" className="text-base font-semibold">Последние операции</h2>
          <Button variant="ghost" onClick={() => { setMonth(dashboardMonth); onAll() }}>Все <ChevronRight /></Button>
        </div>
        <Card className="month-fade month-height px-4 lg:px-0
          [&_li]:gap-x-2 [&_li]:py-2 lg:[&_li]:py-2.5
          [&_li>span]:size-8 [&_li_svg]:size-4
          [&_li_p:first-child]:text-sm [&_li_p:first-child]:font-medium
          [&_li>p]:text-sm [&_li>p]:font-semibold">
          <OperationList receiptOperationIds={receiptOperationIds} onOpenReceipt={onOpenReceipt} budget={budget} month={dashboardMonth} limit={3} />
        </Card>
      </section>

    </div>
    <Card className="max-lg:order-2 lg:col-span-2">
      <Disclosure title="Выплаты за месяц" className="px-4 py-1 sm:px-5">
        <MonthPicker {...payouts.picker} />
        <div {...payouts.region} inert={payouts.leaving}>
          <div className="month-height month-fade grid content-start gap-4">
            {payoutGroups.map(({ id, title, actions, limitLabel }, index) => {
              const income = events.get(id)!
              const allocations = actions.map((action) => events.get(action)!).filter(showEvent)
              const pending = allocations.filter((event) => !event.operation && !event.skipped)
              const completed = allocations.filter((event) => event.operation)
              const date = income.operation?.date ?? income.date
              const difference = income.operation ? income.operation.amount - income.template.amount : 0
              const limit = limits[index]
              return <section key={id} aria-labelledby={`payout-${id}`} className="grid min-w-0 gap-2">
                <div className="grid gap-1 rounded-2xl bg-amount-surface px-3 pt-1 pb-3">
                  <div className="flex min-h-11 items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <EventIcon kind="income" />
                      <CardTitle id={`payout-${id}`}>{title}</CardTitle>
                    </div>
                    {editable && <Button variant="ghost" className="-mr-1 px-2 text-xs text-accent-foreground" onClick={() => onEvent(income)}>
                      {income.operation ? 'Изменить' : 'Подтвердить'}<span className="sr-only"> · {income.template.name}</span>
                    </Button>}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <p className={`wrap-anywhere text-xl font-semibold tabular-nums ${eventAmountColor(income)}`}>{eventAmount(income)}</p>
                    <p>
                      {income.operation ? <span className="font-medium text-success">Получено</span> : date < today ? 'Ожидалась' : 'Ожидается'}{' '}
                      <time dateTime={date} className="whitespace-nowrap">{formatDay(date)}</time>
                    </p>
                    {difference !== 0 && <p className="wrap-anywhere tabular-nums">{signedMoney(difference)} к плану</p>}
                  </div>
                </div>
                {skippedNotice(income)}
                {allocations.length > 0 && <div className="grid gap-1 px-3">
                  {pending.length > 0 && <h3 className="text-sm font-medium text-muted-foreground">После выплаты</h3>}
                  <PayoutActions categories={budget.categories} pending={pending} completed={completed} today={today} editable={editable} onEvent={onEvent} />
                </div>}
                {(limit > 0 || budget.forecast) && <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 text-muted-foreground">
                  <span>{limitLabel}</span>
                  <strong className="wrap-anywhere text-foreground tabular-nums">{money(limit)}</strong>
                </p>}
              </section>
            })}
            {leave.length > 0 && <section className="grid gap-1 rounded-2xl bg-amount-surface px-3 pt-3 pb-1">
              <h3 className="font-semibold">Отпуска и больничные</h3>
              <EventList categories={budget.categories} events={leave} today={today} editable={editable} onEvent={onEvent} />
            </section>}
            {showEvent(monthlyRent) && <section aria-labelledby="monthly-rent-heading" className="grid gap-1 rounded-2xl bg-muted px-3 pt-3 pb-1">
              <CardTitle id="monthly-rent-heading">Аренда</CardTitle>
              <EventList categories={budget.categories} events={[monthlyRent]} today={today} editable={editable} onEvent={onEvent} separated={false} />
            </section>}
          </div>
        </div>
      </Disclosure>
    </Card>

    {!distributed && <div className="max-lg:order-3 lg:hidden"><Button variant="outline" onClick={() => onAdd()} disabled={!editable}><Plus /> Записать операцию</Button></div>}
  </div>
}

function PayoutReconciliation({ income, actions, distributed }: { income: Event; actions: Event[]; distributed: boolean }) {
  if (!distributed || !income.operation) return <p className="text-xs text-muted-foreground lg:[details+&]:py-4 lg:text-sm">Сверка плана и факта не завершена.</p>

  let plan = income.template.amount
  let fact = income.operation.amount
  for (const { template, operation } of actions) {
    // Перевод в резерв уже уменьшил остаток выплаты, поэтому аренду здесь сверяем отдельно.
    if (template.kind === 'rent') continue
    plan -= template.amount
    fact -= operation?.amount ?? 0
  }
  const difference = fact - plan
  const matches = income.operation.amount === income.template.amount &&
    actions.every(({ operation, template }) => operation?.amount === template.amount)
  return <div className="grid gap-1 border-t border-border pt-3">
    <StatusBadge tone={matches ? 'success' : 'warning'}>{matches ? 'План сошёлся' : difference === 0
      ? 'Итог совпал, есть отклонения по делам' : `Итог ${signedMoney(difference)} к плану`}</StatusBadge>
    <p className="wrap-anywhere text-xs text-muted-foreground tabular-nums">
      Остаток выплаты после распределения · план {money(plan)} · факт {money(fact)}
    </p>
  </div>
}

function AvailableBreakdown({ summary }: { summary: ReturnType<typeof dashboard> }) {
  const { limitRemaining } = summary
  return <Disclosure title="Как рассчитано" className="text-sm lg:[&>summary]:text-base">
    <div className="grid gap-3 text-xs text-muted-foreground">
      <dl className="grid gap-2">
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt>Свободный остаток</dt><dd className="wrap-anywhere font-medium tabular-nums text-foreground">{money(summary.spendable)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt>Запланировано до выплаты</dt><dd className="wrap-anywhere font-medium tabular-nums text-foreground">{money(summary.plannedCommitments)}</dd>
        </div>
        {limitRemaining !== null && <div className="flex flex-wrap justify-between gap-x-2">
          <dt>{limitRemaining < 0 ? 'Лимит превышен на' : 'Остаток лимита'}</dt>
          <dd className={`wrap-anywhere font-medium tabular-nums ${limitRemaining < 0 ? 'text-destructive' : 'text-foreground'}`}>{money(Math.abs(limitRemaining))}</dd>
        </div>}
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="rounded-full bg-reserve-surface px-2 text-foreground">Резерв на аренду</dt><dd className="wrap-anywhere font-medium tabular-nums text-foreground">{money(summary.reserved)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="rounded-full bg-savings-surface px-2 text-foreground">Накопления</dt><dd className="wrap-anywhere font-medium tabular-nums text-foreground">{money(summary.savings)}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-2 border-t border-foreground/15 pt-2 text-sm font-bold text-foreground">
          <dt>{summary.available < 0 ? 'Не хватает' : 'Доступно'}</dt>
          <dd className={summary.available < 0 ? 'text-destructive tabular-nums' : 'tabular-nums'}>{money(Math.abs(summary.available))}</dd>
        </div>
      </dl>
      {summary.period.limit > 0 && <div>
        <div className="mb-1 flex flex-wrap justify-between gap-x-2 wrap-anywhere">
          <span>Траты за период</span><span className="tabular-nums">{money(summary.periodSpent)} из {money(summary.period.limit)}</span>
        </div>
        <Progress value={summary.periodSpent} max={summary.period.limit} aria-label="Использованный лимит на период"
          aria-valuetext={`${money(summary.periodSpent)} из ${money(summary.period.limit)}`} />
      </div>}
    </div>
  </Disclosure>
}

function eventAmount(event: Event) {
  const amount = event.operation?.amount ?? event.template.amount
  if (!event.operation && !amount) return '—'
  const { kind } = event.template
  return `${kind === 'income' ? '+' : isExpense(kind) ? '−' : ''}${money(amount)}`
}

function eventAmountColor({ template: { kind } }: Event) {
  return kind === 'income' ? 'text-success' : isExpense(kind) ? 'text-destructive' : 'text-foreground'
}

function PayoutActions({ categories, pending, completed, today, editable, onEvent }: {
  categories: Budget['categories']
  pending: Event[]
  completed: Event[]
  today: string
  editable: boolean
  onEvent: (event: Event) => void
}) {
  return <div className="grid gap-1">
    {pending.length > 0 && <EventList categories={categories} events={pending} today={today} editable={editable} onEvent={onEvent} separated={false} />}
    {completed.length > 0 && <Disclosure title={`Выполнено · ${completed.length}`} className="text-muted-foreground">
      <EventList categories={categories} events={completed} today={today} editable={editable} onEvent={onEvent} separated={false} />
    </Disclosure>}
  </div>
}

function EventIcon({ kind, icon, inPlan, done }: { kind: Operation['kind']; icon?: string; inPlan?: boolean; done?: boolean }) {
  const Icon = eventIcons[kind]
  if (icon && !inPlan) return <CategoryIcon id={icon} className="size-7 [&>svg]:size-4" />
  if (!inPlan) return <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden>
    <Icon className="size-4" />
  </span>
  return <span className="relative size-9" aria-hidden>
    {icon ? <CategoryIcon id={icon} className="size-full" />
      : <Illustration name={kind === 'reserve' ? 'reserve' : payoutStyles[kind].image} className="size-full" />}
    {done && <Check className="absolute -right-0.5 -bottom-0.5 rounded-full bg-success p-0.5 text-card ring-2 ring-card" strokeWidth={3} />}
  </span>
}

function RentProgress({ amount, reserved }: { amount: number; reserved: number }) {
  const coverage = Math.max(0, Math.min(reserved, amount))
  return <span className="col-span-full grid grid-cols-1 gap-1.5 text-xs font-medium tabular-nums">
    <Progress value={coverage} max={amount} aria-label="Резерв на аренду"
      className="bg-card/80 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-success [&::-moz-progress-bar]:bg-success" />
    <span className="flex flex-wrap justify-between gap-x-2">
      <span className="wrap-anywhere">В резерве {money(reserved)}</span>
      <span className="font-semibold text-success">
        {coverage > 0 && coverage * 100 < amount ? '<1' : Math.floor(coverage * 100 / amount)}%
      </span>
    </span>
  </span>
}

function EventList({ categories, events, today, editable, onEvent, rentReserve, separated = true, upcoming = false }: {
  categories: Budget['categories']
  upcoming?: boolean
  events: Event[]
  today: string
  editable: boolean
  onEvent: (event: Event) => void
  rentReserve?: number
  separated?: boolean
}) {
  return <ul className={separated ? 'divide-y divide-border' : 'grid gap-1'}>
    {events.map((event) => {
      const { operation, template } = event
      const date = operation?.date ?? event.date
      const overdue = !operation && template.kind !== 'savings' && template.amount > 0 && event.date < today
      const difference = operation ? operation.amount - template.amount : 0
      const rent = template.kind === 'rent' && rentReserve !== undefined && template.amount > 0
      const hideAmount = upcoming && !operation && !template.amount
      return <li key={`${event.month}-${template.id}`}>
        <Button variant="ghost" disabled={!editable} onClick={() => onEvent(event)}
          className={`grid w-full gap-2 text-left disabled:opacity-100 ${rent
            ? 'grid-cols-[auto_minmax(0,1fr)_auto] rounded-2xl bg-reserve-surface p-3 hover:bg-reserve-surface/75'
            : hideAmount ? 'grid-cols-[auto_minmax(0,1fr)_auto] px-0 py-2'
            : 'grid-cols-[auto_minmax(0,1fr)_fit-content(42%)_auto] px-0 py-2'} ${separated && !rent ? 'rounded-xl' : ''} ${upcoming ? 'gap-x-1.5 py-3 min-[360px]:gap-x-3' : ''}`}>
          <EventIcon kind={template.kind} icon={categories.find(c => c.id === template.categoryId)?.icon}
            inPlan={separated} done={separated && !!operation} />
          <span className={separated ? 'grid gap-0.5 wrap-anywhere' : 'wrap-anywhere'}>
            <span>
              <span className="sr-only">{operation ? 'Изменить' : 'Подтвердить'} · </span>
              {operation && !separated && <Check className="mr-1 inline-block align-text-bottom text-success" aria-hidden />}
              {template.name}
            </span>
            <span className={`flex flex-wrap items-center gap-y-0.5 text-xs font-normal text-muted-foreground ${separated ? 'gap-x-3' : 'gap-x-1'}`}>
              <time dateTime={date}>{formatDay(date)}</time>
              {overdue && <StatusBadge tone="error">Просрочено</StatusBadge>}
            </span>
          </span>
          <span className={hideAmount ? 'sr-only' : `wrap-anywhere font-semibold tabular-nums ${rent ? 'col-span-full text-xl' : 'text-right'} ${separated && !upcoming ? 'self-start' : ''} ${eventAmountColor(event)}`}>
            {hideAmount ? 'Сумма не указана' : eventAmount(event)}
            {difference !== 0 && <span className={`block text-xs font-normal ${isExpense(template.kind) && difference > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
              {signedMoney(difference)} к плану
            </span>}
          </span>
          {editable && (operation ? <ChevronRight className="text-muted-foreground" aria-hidden /> : <Plus className={rent ? 'col-start-3 row-start-1 text-success' : 'text-muted-foreground'} aria-hidden />)}
          {rent && <RentProgress amount={template.amount} reserved={rentReserve} />}
        </Button>
      </li>
    })}
  </ul>
}

export function eventAsOperation(event: Event, today: string): Operation {
  return event.operation ?? {
    id: createId(),
    kind: event.template.kind,
    amount: event.template.amount,
    categoryId: event.template.categoryId,
    note: event.template.name,
    date: today,
    event: { templateId: event.template.id, month: event.month },
  }
}
