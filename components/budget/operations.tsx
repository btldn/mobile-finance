import { useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { format, isValid, parseISO } from 'date-fns'
import { ru } from 'date-fns/locale'
import { CategoryIcon, EmptyState } from './presentation'
import { ArrowDownLeft, CalendarDays, PiggyBank, Plus, ReceiptText, Wallet, X } from 'lucide-react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Card, CardContent } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { controlClass, Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { payoutKind, formatDay, isExpense, kindLabels, money, moneyInput, parseMoney, type Budget, type Kind, type Operation } from '@/lib/budget'
import { OperationsDonut } from './expenses-donut'
import { cn } from '@/lib/utils'
import { MoneyInput } from './controls'
import { MonthPicker, useMonthTransition } from './navigation'
import { OperationsSkeleton } from './loading'

const desktopQuery = '(min-width: 48rem)'
const earliestDate = '1900-01-01'
function previousDay(today: string) {
  return new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)
}

const kindOptions = Object.entries(kindLabels)
const transferIcons = {
  income: { Icon: ArrowDownLeft, tone: 'bg-amount-surface' },
  reserve: { Icon: Wallet, tone: 'bg-reserve-surface' },
  savings: { Icon: PiggyBank, tone: 'bg-savings-surface' },
}

function subscribeToDesktop(change: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

function OperationIcon({ kind, categoryId, className }: { kind: Kind; categoryId?: string; className?: string }) {
  if (kind === 'expense' || kind === 'rent') {
    return <CategoryIcon id={categoryId ?? (kind === 'rent' ? 'housing' : undefined)} className={className} />
  }
  const { Icon, tone } = transferIcons[kind]
  return <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-full', tone, className)}>
    <Icon className="size-5" />
  </span>
}

function monthEntries(budget: Budget, month: string) {
  return budget.operations.filter(({ date }) => date.startsWith(month))
    .reverse() // При равных датах сортировка сохранит обратный порядок добавления.
    .sort((a, b) => b.date.localeCompare(a.date))
}

export function Operations({ budget, month, today, setMonth, editable, onEdit, onAdd, receiptOperationIds }: {
  budget: Budget
  month: string
  today: string
  setMonth: (month: string) => void
  editable: boolean
  onEdit: (operation: Operation) => void
  onAdd: () => void
  receiptOperationIds?: string[]
}) {
  const [view, setView] = useState<'income' | 'expenses'>()
  const [filter, setFilter] = useState<string>()
  const [focusView, setFocusView] = useState<typeof view>()
  const transition = useMonthTransition(month, next => {
    setFocusView(undefined)
    setMonth(next)
  }, true, () => setFilter(undefined))
  const { visibleMonth, leaving } = transition
  function changeSummary(next?: typeof view) {
    function update() {
      setFocusView(next ?? view)
      setView(next)
      setFilter(undefined)
    }
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      update()
      return
    }
    document.startViewTransition(() => flushSync(update))
  }
  const entries = monthEntries(budget, visibleMonth)
  const totals = { income: 0, expenses: 0, savings: 0, reserve: 0 }
  const income = [
    { id: 'salary', name: 'Зарплата', color: 'var(--chart-salary)', value: 0 },
    { id: 'advance', name: 'Аванс', color: 'var(--chart-advance)', value: 0 },
    { id: 'other', name: 'Другие поступления', color: 'var(--chart-other)', value: 0 },
  ]
  const expenses = budget.categories.map(({ id, name, icon }, index) => ({
    id, name, icon: icon ?? id, value: 0,
    color: `oklch(var(--chart-lightness) var(--chart-chroma) ${(280 + index * 137.5) % 360})`,
  }))
  const byCategory = new Map(expenses.map(slice => [slice.id, slice]))
  for (const entry of entries) {
    if (entry.kind === 'income') {
      totals.income += entry.amount
      const id = payoutKind(entry) ?? 'other'
      income.find(slice => slice.id === id)!.value += entry.amount
    } else if (entry.kind === 'savings' || entry.kind === 'reserve') {
      totals[entry.kind] += entry.amount
    } else {
      totals.expenses += entry.amount
      const slice = byCategory.get(entry.categoryId ?? '')
      if (slice) slice.value += entry.amount
    }
  }
  const groups = {
    income: { title: 'Поступления', data: income, tone: 'text-success', sign: '+' },
    expenses: { title: 'Расходы', data: expenses, tone: totals.expenses < 0 ? 'text-success' : 'text-destructive', sign: totals.expenses < 0 ? '+' : '−' },
  }
  const summary = view && groups[view]
  const chartData = summary ? summary.data.filter(slice => slice.value > 0).sort((a, b) => b.value - a.value) : []
  const chartTotal = chartData.reduce((sum, slice) => sum + slice.value, 0)
  const amountLength = Math.max(money(totals.income).length, money(totals.expenses).length)
  const selected = summary?.data.find(slice => slice.value && slice.id === filter)
  const days = new Map<string, Operation[]>()
  for (const entry of entries) {
    if (view === 'income' && (entry.kind !== 'income' || (selected && (payoutKind(entry) ?? 'other') !== selected.id))) continue
    if (view === 'expenses' && (!isExpense(entry.kind) || (selected && entry.categoryId !== selected.id))) continue
    const day = days.get(entry.date)
    if (day) day.push(entry)
    else days.set(entry.date, [entry])
  }
  const yesterday = previousDay(today)
  return <div className="grid gap-4">
    <MonthPicker {...transition.picker} />
    <div className="relative min-w-0" {...transition.region}>
      {transition.placeholder && <div className="month-placeholder pointer-events-none absolute inset-0 overflow-clip opacity-0"
        aria-hidden={!leaving}><OperationsSkeleton detail={!!view} /></div>}
      <div className="month-height grid min-w-0 content-start gap-4" inert={leaving}>
        <div className="month-height grid min-w-0 content-start gap-4">
          {!entries.length ? <Card className="month-fade"><EmptyState title="Пока нет операций">
            {editable && <Button onClick={onAdd}><Plus />Добавить операцию</Button>}
          </EmptyState></Card> : <>
            {!view || !summary ? <div key="overview" className={cn('operation-summary month-fade grid grid-cols-2 gap-3',
              amountLength > 12 && 'max-sm:grid-cols-1', amountLength > 10 && 'max-[360px]:grid-cols-1')}>
              {(['income', 'expenses'] as const).map(kind => {
                const { title, data, tone, sign } = groups[kind]
                return <Card key={kind} className="min-w-0">
                  <Button variant="ghost" autoFocus={focusView === kind}
                    className="h-full w-full flex-col items-stretch gap-1 rounded-3xl p-3 text-left hover:bg-accent/40 sm:p-5"
                    onClick={() => changeSummary(kind)}>
                    <span style={{ viewTransitionName: `summary-${kind}` }}
                      className={cn('wrap-anywhere text-lg font-bold tracking-tight tabular-nums sm:text-xl', tone,
                      amountLength > 10 && amountLength <= 12 && 'min-[361px]:max-sm:text-base')}>{sign}{money(Math.abs(totals[kind]))}</span>
                    <span className="mb-auto">{title}</span>
                    <span aria-hidden className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted">
                      {data.filter(slice => slice.value > 0).sort((a, b) => b.value - a.value).map(slice =>
                        <span key={slice.id} style={{ flex: slice.value, backgroundColor: slice.color }} />)}
                    </span>
                  </Button>
                </Card>
              })}
            </div> : <Card key={view} className="operation-summary" onKeyDown={event => {
              if (event.key === 'Escape') changeSummary()
            }}>
              <CardContent>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="month-fade min-w-0 font-medium">
                    <strong style={{ viewTransitionName: `summary-${view}` }}
                      className={cn('block wrap-anywhere text-2xl tracking-tight tabular-nums sm:text-3xl', summary.tone)}>
                      {summary.sign}{money(Math.abs(totals[view]))}
                    </strong>
                    {summary.title}
                  </h2>
                  <Button autoFocus={focusView === view} size="icon" variant="ghost" className="bg-muted" aria-label="Все операции"
                    onClick={() => changeSummary()}><X /></Button>
                </div>
                {chartTotal > 0 ? <OperationsDonut key={visibleMonth} ready={transition.phase === 'enter'} totalAmount={chartTotal}
                  data={chartData}
                  selected={selected?.id} onSelect={setFilter} />
                  : <p className="month-fade py-5 text-center text-muted-foreground">
                    {view === 'income' ? 'В этом месяце нет поступлений' : totals.expenses < 0 ? 'Возвраты превысили расходы' : 'Расходы за месяц равны нулю'}
                  </p>}
              </CardContent>
            </Card>}
            {!view && (totals.savings > 0 || totals.reserve > 0) && <dl className="month-fade grid gap-2 px-2 text-sm">
              {(['savings', 'reserve'] as const).map(kind => totals[kind] > 0 &&
                <div key={kind} className="flex flex-wrap items-center justify-between gap-1">
                  <dt className="flex items-center gap-2"><OperationIcon kind={kind} className="size-7 [&>svg]:size-4" />{kindLabels[kind]}</dt>
                  <dd className="wrap-anywhere font-semibold tabular-nums">{money(totals[kind])}</dd>
                </div>)}
            </dl>}
          </>}
        </div>
        {!!days.size && <div className="month-fade grid gap-4">
          {Array.from(days, ([date, operations]) => <section key={date} className="grid gap-2">
            <h2 className="px-1 text-xl font-bold tracking-tight">
              <time dateTime={date}>{date === today ? 'Сегодня' : date === yesterday ? 'Вчера' : formatDay(date)}</time>
            </h2>
            <Card className="px-4 sm:px-5">
              <OperationRows budget={budget} operations={operations} editable={editable} onEdit={onEdit} receiptOperationIds={receiptOperationIds} />
            </Card>
          </section>)}
        </div>}
      </div>
    </div>
  </div>
}

export function OperationList({ budget, month, limit, receiptOperationIds, onOpenReceipt }: {
  budget: Budget; month: string; limit: number
  receiptOperationIds?: string[]
  onOpenReceipt: (operation: Operation) => void
}) {
  const operations = monthEntries(budget, month).slice(0, limit)
  return operations.length ? <OperationRows budget={budget} operations={operations}
    receiptOperationIds={receiptOperationIds} onOpenReceipt={onOpenReceipt} />
    : <p className="py-4 text-center text-muted-foreground">За этот месяц операций пока нет.</p>
}

function OperationRows({ budget, operations, editable, onEdit, receiptOperationIds, onOpenReceipt }: {
  onOpenReceipt?: (operation: Operation) => void
  budget: Budget
  operations: Operation[]
  editable?: boolean
  onEdit?: (operation: Operation) => void
  receiptOperationIds?: string[]
}) {
  return <ul className="divide-y divide-border">
    {operations.map((operation) => {
      const category = budget.categories.find(({ id }) => id === operation.categoryId)
      const hasReceipt = receiptOperationIds?.includes(operation.id)
      const refund = operation.amount < 0
      const incoming = operation.kind === 'income' || refund
      const expense = !refund && isExpense(operation.kind)
      const title = (refund ? 'Возврат · ' : '') + (operation.note || category?.name || kindLabels[operation.kind])
      const subtitle = onEdit ? (category?.name !== title && category?.name) || kindLabels[operation.kind] : formatDay(operation.date)
      const amount = `${incoming ? '+' : expense ? '−' : ''}${money(Math.abs(operation.amount))}`
      const icon = <OperationIcon kind={operation.kind} categoryId={category?.icon ?? category?.id} />
      const amountClass = cn('wrap-anywhere text-base font-bold tabular-nums', incoming && 'text-success', expense && 'text-destructive')
      const rowClass = 'grid grid-cols-[auto_minmax(0,1fr)_fit-content(45%)] items-center gap-x-2 py-3 sm:gap-x-4'
      if (onEdit) return <li key={operation.id}>
        <Button variant="ghost" className={cn(rowClass, 'w-full rounded-xl px-0 text-left active:bg-muted disabled:opacity-100')}
          disabled={!hasReceipt && !editable}
          aria-label={`${hasReceipt ? 'Открыть чек' : 'Изменить операцию'} «${title}», ${amount}, ${formatDay(operation.date)}`}
          onClick={() => onEdit(operation)}>
          {icon}
          <span className="min-w-0 wrap-anywhere">
            <span className="block text-base font-semibold">{title}</span>
            {subtitle !== title && <span className="block text-xs font-normal text-muted-foreground">{subtitle}</span>}
            {hasReceipt && <span className="flex items-center gap-1 text-xs"><ReceiptText aria-hidden />Открыть чек</span>}
          </span>
          <span className={cn(amountClass, 'text-right')}>{amount}</span>
        </Button>
      </li>
      return <li key={operation.id} className={cn(rowClass, 'lg:py-4')}>
        {icon}
        <div className="min-w-0">
          <p className="wrap-anywhere text-base font-semibold">{title}</p>
          {subtitle !== title && <p className="wrap-anywhere text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <p className={amountClass}>{amount}</p>
        {hasReceipt && onOpenReceipt && <Button variant="ghost"
          className="col-start-2 -mb-2 w-fit justify-self-start rounded-lg px-0 underline underline-offset-4"
          aria-label={`Открыть чек «${title}», ${amount}, ${formatDay(operation.date)}`}
          onClick={() => onOpenReceipt(operation)}><ReceiptText aria-hidden />Открыть чек</Button>}
      </li>
    })}
  </ul>
}

function OperationSelect({ desktop, id, name, value, options, disabled, required, onChange }: {
  desktop: boolean
  id: string
  name?: string
  value: string
  options: [string, string][]
  disabled: boolean
  required?: boolean
  onChange: (value: string) => void
}) {
  if (!desktop) return <NativeSelect id={id} name={name} value={value} disabled={disabled} required={required}
    onChange={(event) => onChange(event.target.value)}>
    {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </NativeSelect>

  return <Select name={name} value={value} disabled={disabled} required={required} onValueChange={onChange}>
    <SelectTrigger id={id} aria-required={required}><SelectValue /></SelectTrigger>
    <SelectContent>
      {options.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
    </SelectContent>
  </Select>
}

function OperationDatePicker({ id, labelId, value, today, disabled, onChange }: {
  id: string
  labelId: string
  value: string
  today: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const parsed = parseISO(value)
  const selected = isValid(parsed) ? parsed : undefined
  const lastDate = parseISO(today)
  const firstDate = parseISO(earliestDate)

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger id={id} type="button" disabled={disabled} aria-labelledby={`${labelId} ${id}-value`}
      className={cn(controlClass, 'flex items-center justify-between gap-2 text-left')}>
      <span id={`${id}-value`}>{selected ? format(selected, 'd MMMM yyyy', { locale: ru }) : 'Выбрать дату'}</span>
      <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </PopoverTrigger>
    <PopoverContent aria-labelledby={labelId} onOpenAutoFocus={(event) => {
      const panel = event.currentTarget
      const day = panel instanceof HTMLElement ? panel.querySelector<HTMLButtonElement>('[data-day] button[tabindex="0"]') : null
      if (day) {
        event.preventDefault()
        day.focus()
      }
    }}>
      <Calendar mode="single" required autoFocus locale={ru} captionLayout="dropdown" navLayout="around"
        defaultMonth={selected ?? lastDate} selected={selected} today={lastDate} startMonth={firstDate} endMonth={lastDate}
        labels={{ labelPrevious: () => 'Предыдущий месяц', labelNext: () => 'Следующий месяц',
          labelMonthDropdown: () => 'Месяц', labelYearDropdown: () => 'Год' }}
        disabled={{ before: firstDate, after: lastDate }} onSelect={(next) => {
          onChange(format(next, 'yyyy-MM-dd'))
          setOpen(false)
        }} />
    </PopoverContent>
  </Popover>
}

export function OperationForm({ budget, operation, exists, editable, busy, today, onCancel, onSave, onRemove }: {
  budget: Budget
  operation: Operation
  exists: boolean
  editable: boolean
  busy: boolean
  today: string
  onCancel: () => void
  onSave: (operation: Operation) => Promise<void>
  onRemove: (operation: Operation) => Promise<void>
}) {
  const [kind, setKind] = useState(operation.kind)
  const [date, setDate] = useState(operation.date)
  const dateError = !date || date < earliestDate || date > today
    ? 'Выбери дату операции от 1 января 1900 года до сегодня.' : ''
  const [categoryId, setCategoryId] = useState(() => defaultCategoryFor(operation.kind))
  const [confirmedAmount, setConfirmedAmount] = useState(operation.amount)
  const [amountText, setAmountText] = useState(() =>
    !exists && operation.amount === 0 ? '' : moneyInput(operation.amount))
  const [step, setStep] = useState<1 | 2>(1)
  const [returned, setReturned] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const formId = useId()
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const amountError = step === 1 && !confirmDelete ? error : ''
  const desktop = useSyncExternalStore(subscribeToDesktop, () => window.matchMedia(desktopQuery).matches, () => false)

  function defaultCategoryFor(nextKind: Kind) {
    const defaultId = nextKind === 'rent'
      ? budget.templates.find((template) => template.kind === 'rent')?.categoryId
      : budget.categories.find(({ id }) => !budget.templates.some((template) => template.categoryId === id))?.id
    const category = nextKind === operation.kind ? operation.categoryId ?? defaultId : defaultId
    return budget.categories.find(({ id }) => id === category)?.id ?? budget.categories[0]?.id ?? ''
  }

  function goToStep(next: 1 | 2) {
    setError('')
    if (next === 1) setReturned(true)
    setStep(next)
    requestAnimationFrame(() => stepHeading.current?.focus())
  }

  function toggleDelete(next: boolean) {
    if (busy) return
    setError('')
    setConfirmDelete(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      const amount = parseMoney(String(form.get('amount')))
      if (!amount) throw new Error('Сумма операции должна быть больше нуля.')
      if (step === 1) {
        if (dateError) {
          document.getElementById(`${formId}-date`)?.focus()
          return
        }
        setConfirmedAmount(amount)
        goToStep(2)
        return
      }
      if (isExpense(kind) && !budget.categories.some(({ id }) => id === categoryId)) throw new Error('Выбери категорию операции.')
      await onSave({ ...operation, amount, kind, date, note: String(form.get('note')).trim(),
        categoryId: isExpense(kind) ? categoryId : undefined })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить операцию.')
    }
  }

  async function remove() {
    setError('')
    try {
      await onRemove(operation)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось удалить операцию.')
    }
  }

  return <AlertDialog open={confirmDelete} onOpenChange={toggleDelete}>
    <form onSubmit={submit} noValidate={step === 1} className="grid gap-4">
      <div aria-hidden className="grid grid-cols-2 gap-1">
        <div className="h-1 rounded-full bg-primary" />
        <div className={cn('h-1 rounded-full', step === 2 ? 'bg-primary' : 'bg-border')} />
      </div>
      <div className="-mx-1 overflow-hidden px-1 py-1">
        <div className={step === 1 ? 'operation-step grid gap-4' : 'hidden'} data-direction={returned ? 'back' : undefined}>
          <h3 ref={step === 1 ? stepHeading : undefined} tabIndex={-1} className="sr-only">
            Шаг 1 из 2 · Дата, тип и сумма
          </h3>
          <Field className="grid-cols-1">
            <FieldLabel id={`${formId}-date-label`} htmlFor={`${formId}-date`}>Дата</FieldLabel>
            {desktop ? <OperationDatePicker id={`${formId}-date`} labelId={`${formId}-date-label`}
              value={date} today={today} disabled={!editable} onChange={setDate} />
              : <Input id={`${formId}-date`} type="date" name="date" min={earliestDate} max={today}
                className="h-11 max-w-full appearance-none [&::-webkit-date-and-time-value]:text-left"
                aria-invalid={!!dateError || undefined} aria-describedby={dateError ? `${formId}-date-error` : undefined}
                value={date} onChange={(event) => setDate(event.target.value)} required disabled={!editable} />}
            {dateError && <FieldError id={`${formId}-date-error`}>{dateError}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${formId}-kind`}>Тип</FieldLabel>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
              <OperationIcon kind={kind} categoryId={budget.categories.find(c => c.id === categoryId)?.icon ?? categoryId} />
              <OperationSelect desktop={desktop} id={`${formId}-kind`} value={kind} options={kindOptions}
                disabled={!editable || !!operation.event} onChange={(value) => {
                  const nextKind = value as Kind
                  setKind(nextKind)
                  setCategoryId(defaultCategoryFor(nextKind))
                }} />
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${formId}-amount`}>Сумма, ₽</FieldLabel>
            <MoneyInput id={`${formId}-amount`} name="amount" value={amountText || (kind === 'expense' ? '0' : '')} maxLength={undefined}
              onChange={({ currentTarget }) => {
                let value = currentTarget.value
                if (kind === 'expense') {
                  // При вводе слева от единственного нуля убираем его справа от курсора.
                  if ((!amountText || amountText === '0') && currentTarget.selectionStart === value.length - 1 && value.endsWith('0')) {
                    value = value.slice(0, -1)
                  }
                  value = value.replace(/^0+(?=\d)/, '').replace(/^[.,]/, '0$&')
                }
                if (value.length > 12 || !/^\d*(?:[.,]\d{0,2})?$/.test(value)) return
                setAmountText(value)
                setError('')
              }}
              placeholder={kind === 'expense' ? undefined : '0'} disabled={!editable}
              aria-invalid={!!amountError || undefined} aria-describedby={amountError ? `${formId}-amount-error` : undefined}
              className="h-16 text-center text-2xl font-bold aria-invalid:border-destructive md:text-2xl" />
            {amountError && <FieldError id={`${formId}-amount-error`}>{amountError}</FieldError>}
          </Field>
        </div>
        <div className={step === 2 ? 'operation-step grid gap-4' : 'hidden'} data-direction="forward">
          <h3 ref={step === 2 ? stepHeading : undefined} tabIndex={-1} className="sr-only">
            Шаг 2 из 2 · Детали операции
          </h3>
          <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm',
            isExpense(kind) ? 'bg-expense-surface' : kind === 'income' ? 'bg-amount-surface' :
              kind === 'reserve' ? 'bg-reserve-surface' : 'bg-savings-surface')}>
            <div>{kindLabels[kind]}{!dateError && <time className="block text-xs" dateTime={date}>{formatDay(date)}</time>}</div>
            <strong className="wrap-anywhere text-xl tabular-nums">{money(confirmedAmount)}</strong>
          </div>
          {isExpense(kind) && <Field>
            <FieldLabel htmlFor={`${formId}-category`}>Категория</FieldLabel>
            <OperationSelect desktop={desktop} id={`${formId}-category`} name="category" value={categoryId}
              options={budget.categories.map(({ id, name }) => [id, name])} onChange={setCategoryId} disabled={!editable} required />
          </Field>}
          <Field>
            <FieldLabel htmlFor={`${formId}-note`}>Комментарий</FieldLabel>
            <Input id={`${formId}-note`} name="note" defaultValue={operation.note} maxLength={240} disabled={!editable} />
          </Field>
        </div>
      </div>
      {step === 2 && !confirmDelete && error && <FieldError>{error}</FieldError>}
      <div className="grid gap-2 sm:flex sm:justify-end">
        <Button type="submit" loading={busy && !confirmDelete} disabled={!editable}>{step === 1 ? 'Далее' : 'Сохранить'}</Button>
        {step === 1
          ? <Button variant="outline" onClick={onCancel}>Отмена</Button>
          : <Button variant="outline" onClick={() => goToStep(1)}>Назад</Button>}
      </div>
      {exists && <div className="border-t border-border pt-2 text-center">
        <AlertDialogTrigger asChild>
          <Button variant="destructive" disabled={!editable}>Удалить операцию</Button>
        </AlertDialogTrigger>
      </div>}
    </form>
    {exists && <AlertDialogContent>
      <AlertDialogTitle>Удалить эту операцию?</AlertDialogTitle>
      <p className="wrap-anywhere font-semibold tabular-nums">{kindLabels[operation.kind]} · {money(operation.amount)} · {formatDay(operation.date)}</p>
      <AlertDialogDescription>{operation.event
        ? 'Связанный пункт плана снова станет доступен для подтверждения.'
        : 'Запись будет удалена из журнала операций.'}</AlertDialogDescription>
      {error && <FieldError>{error}</FieldError>}
      <AlertDialogFooter>
        <AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Отмена</Button></AlertDialogCancel>
        <Button variant="destructive-solid"
          loading={busy && confirmDelete} onClick={remove} disabled={!editable}>Удалить операцию</Button>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>
}
