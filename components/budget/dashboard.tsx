import { useState } from 'react'
import { Disclosure, StatusBadge } from './presentation'
import { Illustration } from '@/components/ui/illustration'
import { OperationList } from './operations'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, House, PiggyBank, Plus, ReceiptText, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { dashboard, formatMonth, eventsForMonth, formatDay, isExpense, money, payoutLimitsForMonth, scheduledDate, shiftMonth, type Budget, type Operation } from '@/lib/budget'
import { createId } from '@/lib/client'
import { MonthPicker } from './navigation'

type Event = ReturnType<typeof eventsForMonth>[number]

const quickActions = [
  { kind: 'expense', label: 'Расход', icon: ArrowUpRight, tone: 'bg-expense-surface' },
  { kind: 'income', label: 'Доход', icon: ArrowDownLeft, tone: 'bg-success-surface' },
  { kind: 'savings', label: 'В накопления', icon: PiggyBank, tone: 'bg-savings-surface' },
  { kind: 'reserve', label: 'В резерв', icon: House, tone: 'bg-reserve-surface' },
] as const

const payoutGroups = [
  { id: 'salary', title: 'Зарплата', actions: ['utilities', 'reserve-first', 'savings-first'], limitLabel: 'Лимит до аванса' },
  { id: 'advance', title: 'Аванс', actions: ['reserve-second', 'savings-second'], limitLabel: 'Лимит до зарплаты' },
] as const

const signedMoney = (amount: number) => (amount > 0 ? '+' : '') + money(amount)

const eventIcons = { income: ArrowDownLeft, expense: ReceiptText, reserve: Wallet, savings: PiggyBank, rent: House }

export function Dashboard({ budget, today, month, setMonth, editable, onAll, onAdd, onEvent }: {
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
  const [selectedPayoutMonth, setPayoutMonth] = useState<string>()
  const todayMonth = today.slice(0, 7)
  const dashboardMonth = selectedDashboardMonth ?? todayMonth
  const dashboardDate = dashboardMonth === todayMonth ? today
    : scheduledDate(dashboardMonth, dashboardMonth < todayMonth ? 31 : 1)
  const summary = dashboard(budget, dashboardDate)
  const payoutMonth = selectedPayoutMonth ?? month
  const events = new Map(eventsForMonth(budget, payoutMonth).map((event) => [event.template.id, event]))
  const limits = payoutLimitsForMonth(budget, payoutMonth)
  const monthlyRent = events.get('rent')!
  const showEvent = (event: Event) => !budget.forecast || !!event.operation || event.template.amount > 0

  const nearbyMonths = [-1, 0, 1].map((offset) => eventsForMonth(budget, shiftMonth(dashboardMonth, offset)))
  const scheduledPayouts = nearbyMonths.flatMap((monthEvents) =>
    payoutGroups.map((group) => ({ group, monthEvents, income: monthEvents.find(({ template }) => template.id === group.id)! })))
  const { income, group, monthEvents } = scheduledPayouts.findLast(({ income }) => income.date === summary.period.start)!
  const rents = nearbyMonths.flat().filter(({ template, date }) => template.kind === 'rent' &&
    date >= summary.period.start && date < summary.period.end)
  const actions = [...group.actions.map((id) => monthEvents.find(({ template }) => template.id === id)!), ...rents]
    .filter(({ date, operation, template }) => (!budget.startDate || date >= budget.startDate) && (!!operation || template.amount > 0))
  const pending = actions.filter(({ operation }) => !operation)
  const completed = [income, ...actions].filter(({ operation }) => operation)
  const nextAction = income.operation ? pending[0] : undefined
  const otherPending = nextAction ? pending.slice(1) : pending
  const distributed = !!income.operation && !nextAction
  const incomeDate = income.operation?.date ?? income.date
  const nextPayout = scheduledPayouts.find(({ income }) => income.date === summary.period.end)
  const nextPayoutName = nextPayout?.group.id === 'advance' ? 'аванса' : 'зарплаты'
  const payoutLabel = group.id === 'salary' ? 'Записать зарплату' : 'Записать аванс'
  const actionTitle = nextAction?.template.name ?? payoutLabel
  const actionLabel = distributed ? 'Записать расход' : nextAction
    ? isExpense(nextAction.template.kind) ? 'Записать оплату' : 'Записать перевод'
    : 'Внести сумму'
  const actionEvent = income.operation ? nextAction : income
  const displayedEvent = nextAction ?? income
  const spendingAmount = money(Math.max(0, summary.available))

  const wideAmount = distributed && spendingAmount.length > 9
  const funds = [
    { tone: 'savings', label: 'Накопления', value: money(summary.savings) },
    { tone: 'reserve', label: 'Резерв на аренду', value: money(summary.reserved) },
  ] as const
  const wideFunds = funds.some(({ value }) => value.length > 10)
  const payoutDetails = (
    <Card className={distributed ? 'min-w-0' : 'min-w-0 max-lg:-order-1'}>
      <CardContent className="grid gap-3">
        {otherPending.length > 0 && <div className="border-border not-first:border-t not-first:pt-3">
          <h3 className="text-sm font-medium">План действий</h3>
          <EventList events={otherPending} today={dashboardDate} editable={editable} onEvent={onEvent} rentReserve={summary.reserved} />
        </div>}
        {completed.length > 0 && <section className="border-border not-first:border-t not-first:pt-3" aria-labelledby="completed-payout-heading">
          <h3 id="completed-payout-heading" className="text-sm font-medium">Выполнено</h3>
          <EventList events={completed} today={dashboardDate} editable={editable} onEvent={onEvent} />
        </section>}
        <div className="grid gap-1 border-border not-first:border-t not-first:pt-3">
          {!distributed && <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="font-medium">Осталось на повседневные расходы</h3>
              {income.operation && <strong className="wrap-anywhere tabular-nums">{spendingAmount}</strong>}
            </div>
            {income.operation ? <p className="text-xs text-muted-foreground">
              До {nextPayoutName} · <time dateTime={summary.period.end}>{formatDay(summary.period.end)}</time>
              {summary.available < 0 && <span className="block text-destructive">Не хватает {money(-summary.available)}</span>}
            </p> : <p className="text-xs text-muted-foreground">После записи выплаты</p>}
          </>}
          <AvailableBreakdown summary={summary} />
        </div>
        <PayoutReconciliation income={income} actions={actions} distributed={distributed} />
      </CardContent>
    </Card>
  )

  return <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
    <div role="group" aria-label="Месяц на главной" className="flex items-center gap-1 max-lg:-order-3 lg:col-span-2">
      <Button variant="ghost" size="icon" aria-label="Предыдущий месяц" disabled={dashboardMonth <= '1900-01'}
        onClick={() => setDashboardMonth(shiftMonth(dashboardMonth, -1))}><ChevronLeft aria-hidden /></Button>
      <h2 className="min-w-0 px-1 text-3xl font-bold tracking-tight first-letter:uppercase" aria-live="polite">
        {formatMonth(dashboardMonth)}
      </h2>
      <Button variant="ghost" size="icon" aria-label="Следующий месяц" disabled={dashboardMonth >= '2199-12'}
        onClick={() => setDashboardMonth(shiftMonth(dashboardMonth, 1))}><ChevronRight aria-hidden /></Button>
    </div>
    <div className="dashboard-balance contents lg:col-span-2 lg:grid lg:gap-4 lg:rounded-3xl lg:p-6">
      <Card tone="balance" className="max-lg:-order-2 lg:flex lg:items-center lg:justify-between lg:gap-4 lg:bg-transparent" aria-labelledby="current-payout-heading" aria-describedby="current-payout-label">
        <CardHeader className="relative min-h-36 content-center gap-1 pb-1 lg:min-h-28 lg:min-w-0 lg:flex-1 lg:p-0 lg:[container-type:inline-size]">
          {!wideAmount && <Illustration name="purse" className="absolute top-1/2 right-2 size-[min(32vw,9rem)] -translate-y-1/2 lg:right-3 lg:size-28" />}
          <div className={wideAmount ? "grid gap-1" : "relative grid w-[65%] gap-1"}>
            <p id="current-payout-label" className="font-semibold">{distributed ? 'Доступно' : group.title}</p>
            <CardTitle id="current-payout-heading" aria-live="polite"
              className={`font-extrabold wrap-anywhere leading-tight tracking-tight ${distributed
                ? spendingAmount.length > 12 ? 'text-[clamp(1.375rem,7.8vw,2.5rem)] tabular-nums'
                  : 'text-[length:var(--font-size-amount)] lg:text-[clamp(2rem,10cqw,3rem)] tabular-nums'
                : 'text-[length:var(--font-size-action)]'}`}>
              {distributed ? <span key={spendingAmount} className="balance-value block">{spendingAmount}</span> : actionTitle}
            </CardTitle>
            {distributed ? <p className="text-sm text-muted-foreground">
              До {nextPayoutName} · <time className="whitespace-nowrap" dateTime={summary.period.end}>{formatDay(summary.period.end)}</time>
              {summary.available < 0 && <span className="block text-xs text-destructive">Не хватает {money(-summary.available)}</span>}
            </p> : <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-muted-foreground">
              <span>По плану</span>
              <strong className={`wrap-anywhere font-semibold tabular-nums ${eventAmountColor(displayedEvent)}`}>{eventAmount(displayedEvent)}</strong>
              <time dateTime={nextAction?.date ?? incomeDate} className="text-xs">
                {nextAction ? `Срок ${formatDay(nextAction.date)}` : formatDay(incomeDate)}
              </time>
              {nextAction && nextAction.date < dashboardDate && <StatusBadge tone="error">Просрочено</StatusBadge>}
              {nextAction?.template.kind === 'rent' && <span className="text-xs tabular-nums">В резерве {money(summary.reserved)}</span>}
            </p>}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 pt-3 pb-4 sm:px-5 sm:pb-5 lg:p-0">
          <Button size="hero" className="min-w-0 wrap-anywhere whitespace-normal lg:px-6 lg:text-base" disabled={!editable}
            aria-describedby="current-payout-heading" onClick={() => actionEvent ? onEvent(actionEvent) : onAdd()}>{distributed && <Plus aria-hidden />}{actionLabel}</Button>
        </CardContent>
      </Card>

      <div className={wideFunds ? 'grid gap-3 sm:grid-cols-2' : 'grid grid-cols-2 gap-3'}>
        {funds.map(({ tone, label, value }) => <Card key={tone} tone={tone} className="lg:bg-card/80">
          <CardContent className="flex h-full flex-col p-3 pt-1 sm:pt-2 lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-x-4 lg:p-4">
            <Illustration name={tone} className="mx-auto size-24 lg:row-span-2 lg:size-16" />
            <h3 className="mt-auto wrap-anywhere font-semibold">{label}</h3>
            <strong className="block wrap-anywhere text-[clamp(1.125rem,5.9vw,1.5rem)] tracking-tight tabular-nums">
              {value}
            </strong>
          </CardContent>
        </Card>)}
      </div>
    </div>
    <section aria-label="Быстрые действия"
      className={`hidden lg:col-span-2 lg:grid lg:gap-3 ${distributed ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
      {quickActions.filter(({ kind }) => !distributed || kind !== 'expense').map(({ kind, label, icon: Icon, tone }) =>
        <Button key={kind} variant="ghost" className="min-h-16 justify-start gap-2 rounded-2xl bg-card hover:bg-accent"
          disabled={!editable} onClick={() => onAdd(kind)}>
          <span className={`grid size-9 place-items-center rounded-full ${tone}`}><Icon aria-hidden /></span>
          {label}
        </Button>)}
    </section>
    <section aria-labelledby="recent-heading" className="min-w-0 lg:rounded-3xl lg:bg-card lg:px-5 lg:pt-3 lg:pb-1">
      <div className="mb-1 flex items-center justify-between">
        <h2 id="recent-heading" className="text-xl font-bold tracking-tight">Последние операции</h2>
        <Button variant="ghost" onClick={() => { setMonth(dashboardMonth); onAll() }}>Все <ChevronRight /></Button>
      </div>
      <Card className="px-4 lg:px-0">
        <OperationList budget={budget} month={dashboardMonth} limit={3} />
      </Card>
    </section>
    {payoutDetails}

    <Card className="lg:col-span-2">
      <Disclosure title="Выплаты за месяц" className="px-4 py-1 sm:px-5">
        <MonthPicker month={payoutMonth} onChange={setPayoutMonth} />
        <div className="grid gap-4">
          {payoutGroups.map(({ id, title, actions, limitLabel }, index) => {
            const income = events.get(id)!
            const allocations = actions.map((action) => events.get(action)!).filter(showEvent)
            const pending = allocations.filter((event) => !event.operation)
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
              {allocations.length > 0 && <div className="grid gap-1 px-3">
                {pending.length > 0 && <h3 className="text-sm font-medium text-muted-foreground">После выплаты</h3>}
                <PayoutActions pending={pending} completed={completed} today={today} editable={editable} onEvent={onEvent} />
              </div>}
              {(limit > 0 || budget.forecast) && <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 text-muted-foreground">
                <span>{limitLabel}</span>
                <strong className="wrap-anywhere text-foreground tabular-nums">{money(limit)}</strong>
              </p>}
            </section>
          })}
          {showEvent(monthlyRent) && <section aria-labelledby="monthly-rent-heading" className="grid gap-1 rounded-2xl bg-muted px-3 pt-3 pb-1">
            <CardTitle id="monthly-rent-heading">Аренда</CardTitle>
            <EventList events={[monthlyRent]} today={today} editable={editable} onEvent={onEvent} separated={false} />
          </section>}
        </div>
      </Disclosure>
    </Card>

    {!distributed && <div className="lg:hidden"><Button variant="outline" onClick={() => onAdd()} disabled={!editable}><Plus /> Записать операцию</Button></div>}
  </div>
}

function PayoutReconciliation({ income, actions, distributed }: { income: Event; actions: Event[]; distributed: boolean }) {
  if (!distributed || !income.operation) return <p className="text-xs text-muted-foreground">Сверка плана и факта не завершена.</p>

  let plan = income.template.amount
  let fact = income.operation.amount
  for (const { template, operation } of actions) {
    // Перевод в резерв уже уменьшил остаток выплаты, поэтому аренду здесь сверяем отдельно.
    if (template.kind === 'rent') continue
    plan -= template.amount
    fact -= operation!.amount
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
  return <Disclosure title="Как рассчитано" className="text-sm">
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

function PayoutActions({ pending, completed, today, editable, onEvent }: {
  pending: Event[]
  completed: Event[]
  today: string
  editable: boolean
  onEvent: (event: Event) => void
}) {
  return <div className="grid gap-1">
    {pending.length > 0 && <EventList events={pending} today={today} editable={editable} onEvent={onEvent} separated={false} />}
    {completed.length > 0 && <Disclosure title={`Выполнено · ${completed.length}`} className="text-muted-foreground">
      <EventList events={completed} today={today} editable={editable} onEvent={onEvent} separated={false} />
    </Disclosure>}
  </div>
}

function EventIcon({ kind }: { kind: Operation['kind'] }) {
  const Icon = eventIcons[kind]
  return <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden>
    <Icon className="size-4" />
  </span>
}

function EventList({ events, today, editable, onEvent, rentReserve, separated = true }: {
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
      const overdue = !operation && event.date < today
      const difference = operation ? operation.amount - template.amount : 0
      return <li key={`${event.month}-${template.id}`}>
        <Button variant="ghost" disabled={!editable} onClick={() => onEvent(event)}
          className="grid w-full grid-cols-[auto_minmax(0,1fr)_fit-content(42%)_auto] gap-2 px-0 py-2 text-left disabled:opacity-100">
          <EventIcon kind={template.kind} />
          <span className="wrap-anywhere">
            <span className="sr-only">{operation ? 'Изменить' : 'Подтвердить'} · </span>
            {operation && <Check className="mr-1 inline-block align-text-bottom text-success" aria-hidden />}
            {template.name}
            <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs font-normal text-muted-foreground">
              <time dateTime={date}>{formatDay(date)}</time>
              {overdue && <StatusBadge tone="error">Просрочено</StatusBadge>}
            </span>
            {template.kind === 'rent' && rentReserve !== undefined && <span className="block text-xs font-normal text-muted-foreground">
              В резерве <span className="tabular-nums">{money(rentReserve)}</span>
            </span>}
          </span>
          <span className={`wrap-anywhere text-right font-semibold tabular-nums ${eventAmountColor(event)}`}>
            {eventAmount(event)}
            {difference !== 0 && <span className={`block text-xs font-normal ${isExpense(template.kind) && difference > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
              {signedMoney(difference)} к плану
            </span>}
          </span>
          {editable && (operation ? <ChevronRight className="text-muted-foreground" aria-hidden /> : <Plus className="text-muted-foreground" aria-hidden />)}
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
