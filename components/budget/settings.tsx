import { Illustration } from '@/components/ui/illustration'
import { Calendar } from '@/components/ui/calendar'
import { ru } from 'react-day-picker/locale'
import { ChevronLeft, Palmtree } from 'lucide-react'
import { isHoliday, isWorkday } from '@/lib/production-calendar'
import { absenceDays, absencePayments, defaultHireDate, formatDay, localDate, moneyInput, refreshVacationRates, salarySplit, shiftMonth, sickDaily, sickEstimate, vacationDaily, vacationPaymentDate, type Absence } from '@/lib/budget'
import { CategoryIcon, Disclosure, SegmentedControl, StatusBadge } from './presentation'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from 'react'
import {
  CalendarDays, ChevronRight, DatabaseBackup, Download, ListChecks, LogOut, PieChart,
  PiggyBank, Upload, UserRound, Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input, controlClass } from '@/components/ui/input'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import {
  categoryTotals, fixedExpenseTemplate, formatMonth, isExpense, kindLabels, money, monthlyPlan, parseMoney, workbookWorkdays,
  type Budget, type Template,
} from '@/lib/budget'
import { backupSchema } from '@/lib/validation'
import { api, createId, readLocal, writeLocal } from '@/lib/client'
import { matchKey, preview, readPdf, readTransactions, type Draft } from '@/lib/statement'
import { Field, MoneyInput, Notice, Select } from './controls'
import type { ScreenDirection } from './navigation'

const iconColors = {
  leave: 'bg-success-surface',
  statement: 'bg-reserve-surface',
  income: 'bg-amount-surface', payments: 'bg-savings-surface', limits: 'bg-expense-surface',
  calendar: 'bg-reserve-surface', manual: 'bg-muted', backup: 'bg-muted', account: 'bg-muted',
}

const templateGroups = [
  { title: 'Поступления', icon: Wallet, kinds: ['income'] },
  { title: 'Обязательные платежи', icon: CalendarDays, kinds: ['rent', 'expense'] },
  { title: 'Резерв и накопления', icon: PiggyBank, kinds: ['reserve', 'savings'] },
]

export const settingsSections = {
  leave: { label: 'Отпуска и больничные', icon: Palmtree },
  statement: { label: 'Импорт выписки', icon: Upload },
  income: { label: 'Доход и остаток', icon: Wallet },
  payments: { label: 'Платежи и накопления', icon: PiggyBank },
  limits: { label: 'Лимиты категорий', icon: PieChart },
  calendar: { label: 'Календарь выплат', icon: CalendarDays },
  manual: { label: 'Ручной план', icon: ListChecks },
  backup: { label: 'Резервная копия', icon: DatabaseBackup },
  account: { label: 'Аккаунт', icon: UserRound },
}

export type SettingsSection = keyof typeof settingsSections

const groups = [
  { title: 'Бюджет', items: ['income', 'payments', 'limits', 'calendar', 'leave', 'manual'] },
  { title: 'Данные и доступ', items: ['statement', 'backup', 'account'] },
] as const

const calendarFields = [
  { name: 'daysOff', label: 'Праздники и другие выходные', working: false },
  { name: 'extraWorkdays', label: 'Дополнительные рабочие дни', working: true },
] as const

function readWorkdays(data: FormData) {
  const workdays: Record<string, boolean> = {}
  for (const { name, working } of calendarFields) {
    for (const date of String(data.get(name)).split(/[\s,;]+/).filter(Boolean)) {
      if (!/^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date) {
        throw new Error('Введи даты календаря в формате ГГГГ-ММ-ДД.')
      }
      if (workdays[date] === !working) throw new Error('Одна дата указана и как рабочий, и как выходной день.')
      workdays[date] = working
    }
  }
  return workdays
}

const monthNames = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat('ru', { month: 'long' }).format(new Date(2026, i, 1)))

function LeavePlanner({ budget, today, editable, busy, onSave }: {
  budget: Budget; today: string; editable: boolean; busy: boolean; onSave: (budget: Budget) => Promise<void>
}) {
  const forecast = budget.forecast!
  const periods = forecast.absences ?? []
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [anchor, setAnchor] = useState('')
  const [hover, setHover] = useState('')
  const [draft, setDraft] = useState<Absence>()
  const [error, setError] = useState('')
  const calendar = useRef<HTMLDivElement>(null)
  const allowance = forecast.vacationDays?.[year] ?? 28
  const planned = periods.filter(p => p.kind === 'vacation')
    .reduce((sum, p) => sum + absenceDays(p, forecast.workdays, String(year)).paid, 0)
  const find = (date: string) => periods.find(p => p.start <= date && date <= p.end)
  const [from, to] = [anchor, hover || anchor].sort()
  function band(date: string) {
    if (anchor && date >= from && date <= to) return { start: from, end: to, kind: 'preview' }
    return find(date)
  }
  function pick(day: Date) {
    const date = localDate(day)
    const existing = find(date)
    if (!editable || existing) {
      if (existing) setDraft(existing)
      setAnchor('')
      return
    }
    if (!anchor) {
      setAnchor(date)
      setHover(date)
      return
    }
    const [start, end] = [anchor, date].sort()
    setAnchor('')
    setDraft({ id: createId(), start, end, kind: 'vacation', payment: vacationPaymentDate(budget, start),
      daily: 0, autoDaily: true })
  }
  async function saveAllowance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = Number(new FormData(event.currentTarget).get('days'))
    setError('')
    try {
      await onSave({ ...budget, forecast: { ...forecast, vacationDays: { ...forecast.vacationDays, [year]: value } } })
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить дни.') }
  }
  return <Card className="leave-planner @container min-w-0">
    <style>{`
      @media (min-width: 80rem) {
        .app-shell:has(.leave-planner) { max-width: 94rem; }
        .app-main:has(.leave-planner) { width: 100%; }
      }
    `}</style>
    <CardContent className="grid min-w-0 gap-4">
      <div className="flex items-center justify-between">
        <Button size="icon" variant="ghost" aria-label="Предыдущий год" disabled={year <= 1901} onClick={() => setYear(year - 1)}><ChevronLeft /></Button>
        <h2 className="text-xl font-bold" aria-live="polite">{year}</h2>
        <Button size="icon" variant="ghost" aria-label="Следующий год" disabled={year >= 2198} onClick={() => setYear(year + 1)}><ChevronRight /></Button>
      </div>
      <dl className="grid grid-cols-3 gap-1 text-center">
        {['Положено', 'В плане', 'Осталось'].map((label, i) => <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums">{[allowance, planned, allowance - planned][i]}</dd>
        </div>)}
      </dl>
      <Disclosure animated title={`Дни отпуска на ${year} год`}>
        <form key={year} className="flex items-end gap-2" onSubmit={saveAllowance}>
          <Field label="С учётом переноса"><Input name="days" type="number" required min={0} max={366} defaultValue={allowance} disabled={!editable} /></Field>
          <Button type="submit" variant="outline" disabled={!editable || busy}>Сохранить</Button>
        </form>
      </Disclosure>
      <SickSettings key={year} year={year} budget={budget} editable={editable} busy={busy} onSave={onSave} />
      {error && <Notice error>{error}</Notice>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {Object.entries({ 'Отпуск': 'bg-success', 'Больничный': 'bg-amount-surface', 'Выходной': 'bg-muted', 'Праздник': 'bg-destructive' }).map(([label, color]) =>
          <span key={label} className="flex items-center gap-1"><span className={`size-3 rounded-sm ${color}`} />{label}</span>)}
      </div>
      <Select aria-label="Перейти к месяцу" value="" onChange={event => {
        const grid = calendar.current?.querySelectorAll('table')[Number(event.target.value)]
        grid?.parentElement?.scrollIntoView({ block: 'center' })
        grid?.querySelector('button')?.focus({ preventScroll: true })
      }}>
        <option value="" disabled>Перейти к месяцу</option>
        {monthNames.map((name, i) => <option key={name} value={i}>{name[0].toUpperCase() + name.slice(1)}</option>)}
      </Select>
      <div className="flex items-center justify-between gap-1 text-sm" aria-live="polite">
        {anchor ? <>С {formatDay(anchor)} · выбери конец<Button variant="ghost" onClick={() => setAnchor('')}>Сбросить</Button></>
          : editable ? 'Выбери начало и конец периода или открой сохранённый.' : 'Просмотр сохранённых периодов'}
      </div>
      <div ref={calendar} onKeyDown={e => { if (e.key === 'Escape') setAnchor('') }}>
        <Calendar key={year} locale={ru} month={new Date(year, 0, 1)} numberOfMonths={12} hideNavigation disableNavigation
          showOutsideDays={false} onDayClick={pick}
          onDayMouseEnter={date => { if (anchor) setHover(localDate(date)) }}
          onDayFocus={date => { if (anchor) setHover(localDate(date)) }}
          classNames={{
            months: 'grid grid-cols-1 gap-x-4 gap-y-6 @min-[34rem]:grid-cols-2 @min-[45rem]:grid-cols-3 @min-[69rem]:grid-cols-6',
            month_caption: 'text-center font-semibold capitalize',
            month_grid: 'mt-1 w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-0.5',
            hidden: 'invisible bg-transparent!',
            day_button: 'w-full h-10 @min-[34rem]:h-8 @min-[69rem]:h-6 @min-[69rem]:text-xs rounded-md focus-visible:outline-2 focus-visible:outline-ring',
          }}
          modifiers={{
            free: d => !band(localDate(d)),
            rest: d => !isWorkday(localDate(d), forecast.workdays) && !band(localDate(d)),
            holiday: d => isHoliday(localDate(d)),
            vacation: d => band(localDate(d))?.kind === 'vacation',
            sick: d => band(localDate(d))?.kind === 'sick',
            preview: d => band(localDate(d))?.kind === 'preview',
            bandStart: d => band(localDate(d))?.start === localDate(d),
            bandEnd: d => band(localDate(d))?.end === localDate(d),
          }}
          modifiersClassNames={{
            rest: 'rounded-md bg-muted text-muted-foreground', holiday: '[&_button]:text-destructive',
            free: '[&_button:hover]:bg-accent/50',
            vacation: 'bg-success/25 text-success', sick: 'bg-amount-surface',
            preview: 'bg-accent', bandStart: 'rounded-l-full', bandEnd: 'rounded-r-full',
          }} />
      </div>
      {draft && <LeaveEditor initial={draft} budget={budget} busy={busy} editable={editable}
        onClose={() => setDraft(undefined)} onSave={onSave} />}
    </CardContent>
  </Card>
}

function LeaveEditor({ initial, budget, editable, busy, onClose, onSave }: {
  initial: Absence; budget: Budget; editable: boolean; busy: boolean
  onClose: () => void; onSave: (budget: Budget) => Promise<void>
}) {
  const forecast = budget.forecast!
  const periods = forecast.absences ?? []
  const others = periods.filter(p => p.id !== initial.id)
  const editing = others.length !== periods.length
  const confirmed = budget.operations.some(op => op.event?.templateId.startsWith(`leave-${initial.id}-`))
  const locked = !editable || confirmed || busy
  const [draft, setDraft] = useState(initial)
  const [rate, setRate] = useState(initial.daily ? moneyInput(initial.daily) : '')
  const [manual, setManual] = useState(!initial.autoDaily)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const sick = draft.kind === 'sick'
  const automatic = !manual
  const validStart = draft.start.length === 10
  const sickness = sick && validStart ? sickEstimate({ ...forecast, absences: others }, draft.start) : null
  const estimate = sickness?.daily ?? (!sick && validStart
    ? vacationDaily({ ...forecast, absences: others }, draft.start) : 0)
  const base = confirmed ? initial.daily : estimate
  const shownRate = sick && base && validStart && (!confirmed || initial.autoDaily)
    ? sickDaily(base, draft.start, draft.start.slice(0, 7)) : base
  let daily = automatic ? (confirmed ? initial.daily : estimate) : 0
  if (!automatic) {
    try { daily = parseMoney(rate) } catch { /* Незаконченный ввод */ }
  }
  const period = { ...draft, daily, autoDaily: automatic || undefined }
  const length = (Date.parse(period.end) - Date.parse(period.start)) / 86400000 + 1
  const invalid = period.start < '1900-01-01' || period.end > '2199-12-31' || !(length > 0 && length <= 366) ? 'Выбери от 1 до 366 календарных дней.'
    : others.some(p => p.start <= period.end && p.end >= period.start) ? 'Уже есть период на эти даты.' : ''
  const days = invalid ? null : absenceDays(period, forecast.workdays)
  const fund = sick && length > 3
  const saved = { ...period, fundPayment: fund ? period.fundPayment ?? period.end : undefined }
  const payments = days?.paid && period.payment && (!fund || saved.fundPayment) ? absencePayments(saved, forecast.tax) : []
  const withPeriods = (absences: Absence[]) => ({ ...budget, forecast: { ...forecast, absences } })
  const before = withPeriods(others)
  const after = withPeriods([...others, saved])
  const months = new Set(payments.map(p => p.month))
  if (days) {
    for (let m = period.start.slice(0, 7); m <= period.end.slice(0, 7); m = shiftMonth(m, 1)) months.add(m)
  }
  async function commit(remove: boolean) {
    if (locked) return
    setError('')
    try {
      await onSave(refreshVacationRates(remove ? before : after))
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить период.') }
  }
  return <ResponsiveDialog open busy={busy} onClose={onClose} title={editing ? 'Изменить период' : 'Новый период'}>
    <div className="grid gap-4 text-sm">
      <SegmentedControl<Absence['kind']> label="Вид отсутствия" disabled={locked} value={period.kind}
        options={[['vacation', 'Отпуск'], ['sick', 'Больничный']]} onChange={kind => {
          if (kind === period.kind) return
          const previous = kind === initial.kind ? initial : undefined
          setManual(!!previous && !previous.autoDaily)
          setRate(previous?.daily ? moneyInput(previous.daily) : '')
          setDraft({ ...draft, kind, payment: kind === 'sick' ? period.end : vacationPaymentDate(budget, period.start) })
        }} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Начало"><Input type="date" disabled={locked} value={draft.start} onChange={e => {
          const start = e.target.value
          setDraft({ ...draft, start, payment: sick ? draft.payment : vacationPaymentDate(budget, start) })
        }} /></Field>
        <Field label="Конец"><Input type="date" disabled={locked} value={draft.end} onChange={e => setDraft({ ...draft, end: e.target.value })} /></Field>
      </div>
      {invalid ? <Notice error>{invalid}</Notice> : days && <p>{length} календ. дн. · оплачивается {days.paid} · пропущено рабочих {days.missed}</p>}
      {days?.paid === 0 && <Notice error>В выбранном отпуске только праздники.</Notice>}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div>
            <p className="text-xs text-muted-foreground">{confirmed ? 'Сохранённая ставка' : 'Прогноз за день'} до НДФЛ</p>
            <strong className="text-2xl tracking-tight tabular-nums">{shownRate ? money(shownRate) : '—'}</strong>
          </div>
          {!locked && <Button variant="ghost" onClick={() => {
            if (!manual) setRate(shownRate ? moneyInput(shownRate) : '')
            setManual(!manual)
          }}>{manual ? 'Вернуть авторасчёт' : 'Указать вручную'}</Button>}
        </div>
        {!confirmed && sickness && automatic && daily > 0 && <div className="flex flex-wrap gap-1.5">
          <StatusBadge tone="neutral">По стажу · {sickness.percent}%</StatusBadge>
          {shownRate > estimate && <StatusBadge tone="success">По МРОТ</StatusBadge>}
          {sickness.provisional && <StatusBadge tone="warning">{sickness.minimum ? 'МРОТ 2027 г.' : 'Без МРОТ'}</StatusBadge>}
        </div>}
        {automatic && !daily && draft.start && <Notice>{sickness && draft.start < sickness.hired
          ? 'Больничный начинается до трудоустройства. Проверь даты или параметры больничных.'
          : 'Не хватает данных для прогноза. Укажи ставку вручную или проверь настройки дохода.'}</Notice>}
      </div>
      {!automatic && <Field label={sick ? 'Пособие за день до НДФЛ, ₽' : 'Средний дневной заработок до НДФЛ, ₽'}>
        <MoneyInput value={rate} placeholder="0,00" disabled={locked} onChange={e => setRate(e.target.value)} />
      </Field>}
      <Disclosure animated title="Ожидаемые даты выплат">
        <Field label={sick ? 'Работодатель' : 'Отпускные'}><Input type="date" disabled={locked} value={draft.payment}
          onChange={e => setDraft({ ...draft, payment: e.target.value })} /></Field>
        {fund && <Field label="СФР"><Input type="date" disabled={locked} value={saved.fundPayment}
          onChange={e => setDraft({ ...draft, fundPayment: e.target.value })} /></Field>}
      </Disclosure>
      {!automatic && rate && !daily && <Notice error>Введи положительную сумму с точностью до копеек.</Notice>}
      {payments.length > 0 && daily > 0 && <div className="grid min-w-0 gap-3 tabular-nums" aria-live="polite">
        {[...months].sort().map(month => {
          const pay = salarySplit(after.forecast, month)
          const income = monthlyPlan(after, month)!.income
          const baseline = monthlyPlan(before, month)!.income
          const delta = income - baseline
          const leave = payments.filter(p => p.month === month)
          const other = income - pay.advance - pay.salary - leave.reduce((sum, p) => sum + p.template.amount, 0)
          const rows = [
            ...leave.map(({ template, date }) => ({ label: template.name, amount: template.amount, date, color: 'var(--chart-other)' })),
            ...(other > 0 ? [{ label: 'Другие отпускные и больничные', amount: other, date: '', color: 'var(--muted-foreground)' }] : []),
            { label: 'Аванс', amount: pay.advance, date: '', color: 'var(--chart-advance)' },
            { label: 'Зарплата', amount: pay.salary, date: '', color: 'var(--chart-salary)' },
          ]
          return <section key={month} className="grid min-w-0 gap-4 rounded-2xl bg-muted px-4 pt-4 pb-1">
            <div className="grid gap-1">
              <h3 className="text-sm font-semibold first-letter:uppercase">{formatMonth(month)}</h3>
              <p className="mt-1 text-xs text-muted-foreground">Доход на руки</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-2xl tracking-tight wrap-anywhere">{money(income)}</strong>
                <StatusBadge tone={delta > 0 ? 'success' : delta < 0 ? 'error' : 'neutral'}>
                  <span className="sr-only">Изменение дохода </span>
                  {delta === 0 ? 'Без изменений' : `${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`}
                </StatusBadge>
              </div>
            </div>
            {income > 0 && <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
              {rows.filter(row => row.amount > 0).map(row =>
                <span key={row.label} className="min-w-0.5" style={{ backgroundColor: row.color, flex: row.amount }} />)}
            </div>}
            <dl className="grid gap-3">
              {rows.map(row => <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <dt className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-baseline gap-x-2">
                  <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: row.color }} />
                  <span className="wrap-anywhere">{row.label}</span>
                  {row.date && <time dateTime={row.date} className="col-start-2 text-xs text-muted-foreground">{formatDay(row.date)}</time>}
                </dt>
                <dd className="ml-auto font-semibold wrap-anywhere">{money(row.amount)}</dd>
              </div>)}
            </dl>
            <Disclosure animated title="Как рассчитано" className="border-t border-border">
              <p>Без этого периода доход составил бы {money(baseline)} на руки.</p>
              {!confirmed && !sick && automatic && <p className="text-muted-foreground">Оценка за 12 месяцев до начала отпуска по текущему окладу, премии и отмеченным отсутствиям.</p>}
              {sickness && automatic && !confirmed && <>
                <dl className="grid gap-2 tabular-nums">
                  <div className="flex justify-between gap-2">
                    <dt>Стаж с {sickness.hired.split('-').reverse().join('.')}</dt>
                    <dd className="font-semibold">{sickness.percent}%</dd>
                  </div>
                  {sickness.years.map(y => <div key={y.year} className="flex flex-wrap justify-between gap-1">
                    <dt>Заработок за {y.year}{y.estimated && ' (прогноз)'}</dt>
                    <dd className="font-semibold">{money(y.amount)}</dd>
                  </div>)}
                </dl>
                <p className="text-muted-foreground">Заработок за два года делим на 730 и применяем ставку по стажу.
                  {shownRate > estimate && ' Получилось меньше минимума, поэтому берём МРОТ и делим на число дней в месяце. Вверху показана ставка за первый месяц.'}</p>
              </>}
              {sick && <p className="text-muted-foreground">Первые три дня оплачивает работодатель, с четвёртого — СФР.</p>}
              <p className="text-muted-foreground">Аванс и зарплата учтены за отработанные дни месяца. Зарплата поступит в следующем платёжном периоде. Отпускные и больничные входят в месяц ожидаемой выплаты.</p>
            </Disclosure>
          </section>
        })}
      </div>}
      {error && <Notice error>{error}</Notice>}
      {confirmed ? <Notice>Выплата подтверждена. Чтобы изменить период, сначала удали связанную операцию.</Notice>
        : editable && (deleting ? <>
          <p>Удалить период и пересчитать план?</p>
          <Button variant="destructive-solid" loading={busy} onClick={() => void commit(true)}>Да, удалить</Button>
          <Button variant="outline" disabled={busy} onClick={() => setDeleting(false)}>Отмена</Button>
        </> : <>
          <Button disabled={!daily || !payments.length} loading={busy} onClick={() => void commit(false)}>Сохранить период</Button>
          {editing && <Button variant="destructive" disabled={busy} onClick={() => setDeleting(true)}>Удалить период</Button>}
        </>)}
    </div>
  </ResponsiveDialog>
}

function SickSettings({ year, budget, editable, busy, onSave }: {
  year: number; budget: Budget; editable: boolean; busy: boolean; onSave: (budget: Budget) => Promise<void>
}) {
  const forecast = budget.forecast!
  const settings = forecast.sickPay
  const [hired, setHired] = useState(settings?.hired ?? defaultHireDate)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const years = [year - 2, year - 1, year].filter(y => y >= 1900)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError('')
    try {
      const earnings = { ...settings?.earnings }
      for (const y of years) {
        const value = form.get(String(y))
        if (value === null) continue
        if (String(value).trim()) earnings[y] = parseMoney(String(value))
        else delete earnings[y]
      }
      if (forecast.absences?.some(p => p.kind === 'sick' && p.autoDaily && p.start < hired)) {
        throw new Error('В календаре есть больничный до этой даты трудоустройства.')
      }
      await onSave(refreshVacationRates({ ...budget, forecast: { ...forecast, sickPay: { hired, earnings } } }))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить параметры.') }
  }
  return <Disclosure animated title="Параметры больничных">
    <form className="grid gap-3" onSubmit={save} onChange={() => setSaved(false)}>
      <Field label="Начало непрерывного стажа">
        <Input type="date" min="1900-01-01" max="2199-12-31" required value={hired}
          onChange={e => setHired(e.target.value)} disabled={!editable} />
      </Field>
      <p className="text-xs text-muted-foreground">Для больничного в {year} году учитываются два предыдущих года. До трудоустройства заработок равен нулю. Оставь поле пустым для прогноза по окладу и премии.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {years.map(y => {
          const prior = y < Number(hired.slice(0, 4))
          return <Field key={y} label={`${y} · до НДФЛ, ₽`}>
            <Input name={String(y)} inputMode="decimal" maxLength={12}
              defaultValue={settings?.earnings[y] === undefined ? '' : moneyInput(settings.earnings[y])}
              placeholder={prior ? '0' : 'Авто'} disabled={prior || !editable} />
          </Field>
        })}
      </div>
      <p className="text-xs text-muted-foreground">Вводи заработок, облагаемый страховыми взносами. Прогноз рассчитан для полной ставки без районного коэффициента.</p>
      {error && <Notice error>{error}</Notice>}
      {saved && <Notice success>Параметры сохранены</Notice>}
      <Button type="submit" variant="outline" loading={busy} disabled={!editable}>Сохранить параметры</Button>
    </form>
  </Disclosure>
}

function BonusFields({ forecast, editable }: { forecast: Budget['forecast']; editable: boolean }) {
  const [daily, setDaily] = useState(forecast?.dailyBonus !== undefined)
  return <div className="grid gap-4 sm:grid-cols-2">
    <Field label="Расчёт премии">
      <Select value={daily ? 'daily' : 'monthly'} disabled={!editable}
        onChange={event => setDaily(event.target.value === 'daily')}>
        <option value="monthly">Фиксированная за месяц</option>
        <option value="daily">За рабочий день</option>
      </Select>
    </Field>
    <div hidden={daily}>
      <Field label="Премия за месяц до НДФЛ, ₽"><MoneyInput name="bonus" amount={forecast?.bonus} disabled={!editable || daily} /></Field>
    </div>
    <div hidden={!daily}>
      <Field label="Премия за день до НДФЛ, ₽"><MoneyInput name="dailyBonus" amount={forecast?.dailyBonus} disabled={!editable || !daily} /></Field>
    </div>
    {daily && <p className="text-xs text-muted-foreground sm:col-span-2">Ставка умножается на отработанные дни за вычетом отпусков и больничных.</p>}
  </div>
}

export function Settings({ receiptOperationIds, section, direction, heading, onOpen, budget, revision, editable, busy, today, onSave, onRestore, onLogout }: {
  receiptOperationIds?: string[]
  section: SettingsSection | null
  direction?: ScreenDirection
  heading: RefObject<HTMLHeadingElement | null>
  onOpen: (section: SettingsSection) => void
  budget: Budget
  revision: number
  editable: boolean
  busy: boolean
  today: string
  onSave: (budget: Budget) => Promise<void>
  onRestore: (data: { version: 1 | 2; budget: Budget; food?: unknown }) => Promise<void>
  onLogout: () => void
}) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState<{ version: 1 | 2; budget: Budget; food?: unknown } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [automatic, setAutomatic] = useState(Boolean(budget.forecast) || revision === 0)
  const fileInput = useRef<HTMLInputElement>(null)
  const menuItems = useRef<Partial<Record<SettingsSection, HTMLButtonElement | null>>>({})
  const previousSection = useRef<SettingsSection | null>(null)
  const { forecast } = budget
  const forecastMode = Boolean(forecast) || automatic
  const month = today.slice(0, 7)
  const rent = budget.templates.find(({ id }) => id === 'rent')!
  const rentIcon = budget.categories.find(c => c.id === rent.categoryId)?.icon
  const utilities = budget.templates.find(({ id }) => id === 'utilities')!
  const categories = budget.categories.filter(({ id }) => !fixedExpenseTemplate(budget, id))
  const schedule = budget.templates.filter(({ kind }) => kind === 'income' || isExpense(kind))
  const requiresForecast = !forecast && (section === 'payments' || section === 'calendar' || section === 'leave')
  const plan = section === 'income' ? monthlyPlan(budget, month) : null

  useEffect(() => {
    setError('')
    setNotice('')
    if (section) {
      heading.current?.focus({ preventScroll: true })
    } else if (previousSection.current) {
      menuItems.current[previousSection.current]?.focus()
    }
    previousSection.current = section
  }, [heading, section])

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError('')
    setNotice('')
    try {
      const getMoney = (name: string) => parseMoney(String(data.get(name)))
      const updateTemplates = () => budget.templates.map((template) => {
        const day = data.get(`day-${template.id}`)
        const amount = data.get(`amount-${template.id}`)
        return {
          ...template,
          day: day === null ? template.day : Number(day),
          amount: amount === null ? template.amount : parseMoney(String(amount)),
        }
      })
      let changes: Partial<Budget>
      switch (section) {
        case 'income': {
          changes = { openingBalance: getMoney('openingBalance') }
          if (!forecastMode) break
          const tax = getMoney('tax')
          if (tax > 10_000) throw new Error('Ставка НДФЛ должна быть от 0 до 100%.')
          changes.forecast = {
            absences: forecast?.absences, vacationDays: forecast?.vacationDays, sickPay: forecast?.sickPay,
            salary: getMoney('salary'), tax,
            bonus: data.has('bonus') ? getMoney('bonus') : forecast?.bonus ?? 0,
            ...(data.has('dailyBonus') ? { dailyBonus: getMoney('dailyBonus') } : {}),
            savings: forecast?.savings ?? budget.templates.reduce((sum, template) =>
              template.kind === 'savings' ? sum + template.amount : sum, 0),
            workdays: forecast?.workdays ?? {},
          }
          break
        }
        case 'payments':
          if (!forecast) return
          changes = { templates: updateTemplates(), forecast: { ...forecast, savings: getMoney('savings') } }
          break
        case 'limits':
          changes = {
            categories: budget.categories.map((category) => category.id === 'other' || fixedExpenseTemplate(budget, category.id)
              ? category : { ...category, limit: getMoney(`limit-${category.id}`) }),
          }
          break
        case 'calendar':
          if (!forecast) return
          changes = { templates: updateTemplates(), forecast: { ...forecast, workdays: readWorkdays(data) } }
          break
        case 'manual':
          changes = { templates: updateTemplates(), periodLimits: [getMoney('firstLimit'), getMoney('secondLimit')] }
          break
        default:
          return
      }
      await onSave(refreshVacationRates({ ...budget, ...changes }))
      setNotice('Настройки сохранены.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить настройки.')
    }
  }

  async function exportFile() {
    setError('')
    setExporting(true)
    try {
      const backup = await api('/api/receipts?backup=1')
      const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `budget-${today}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить копию.')
    } finally {
      setExporting(false)
    }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setPending(null)
    setNotice('')
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('Файл слишком большой.')
      const document = JSON.parse(await file.text())
      const version = document?.version
      const backup = backupSchema.safeParse({ ...document, version: 1 })
      if (!backup.success || (version !== 1 && version !== 2)) throw new Error('Выбери действительную резервную копию бюджета.')
      setPending({ version, budget: backup.data.budget, food: document.food })
    } catch {
      setError('Не удалось прочитать резервную копию. Проверь файл.')
    }
  }

  async function restore() {
    if (!pending) return
    setError('')
    try {
      await onRestore(pending)
      setAutomatic(Boolean(pending.budget.forecast))
      setPending(null)
      setNotice('Бюджет восстановлен из файла.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось восстановить бюджет.')
    }
  }

  function cancelRestore() {
    setPending(null)
    setError('')
  }

  if (!section) return <div key="menu" className="grid gap-6" data-screen-direction={direction}>
    <Card className="p-4">
      <label className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-base font-semibold">Тема</span>
        <select className={`${controlClass} max-w-44`}
          defaultValue={typeof document === 'undefined' ? 'system' : document.documentElement.dataset.preference}
          onChange={({ target }) => {
            document.documentElement.dataset.preference = target.value
            writeLocal('budget-theme', target.value)
            window.dispatchEvent(new Event('budget-theme'))
          }}>
          <option value="system">Как в системе</option>
          <option value="light">Светлая</option>
          <option value="dark">Тёмная</option>
        </select>
      </label>
    </Card>
    {groups.map(({ title, items }) => <section key={title} className="grid gap-2">
      <h2 className="px-1 text-xl font-bold tracking-tight">{title}</h2>
      <Card className="px-2 py-1">
        <ul className="divide-y divide-border">
          {items.filter((item) => item !== 'manual' || !forecast).map((item) => {
            const { label, icon: Icon } = settingsSections[item]
            return <li key={item}>
              <Button ref={(element) => { menuItems.current[item] = element }} variant="ghost"
                className="min-h-16 w-full justify-start gap-3 text-left" onClick={() => onOpen(item)}>
                <span className={`grid size-10 shrink-0 place-items-center rounded-2xl [&_svg]:size-5 ${iconColors[item]}`}><Icon aria-hidden /></span>
                <span className="flex-1">{label}</span>
                <ChevronRight aria-hidden className="shrink-0 text-muted-foreground" />
              </Button>
            </li>
          })}
        </ul>
      </Card>
    </section>)}
  </div>

  return <div key={section} className="grid gap-4" data-screen-direction={direction}>
    {notice && <Notice success>{notice}</Notice>}
    {plan && <Card tone="balance">
      <CardContent className="flex items-center justify-between gap-2">
        <dl className="grid min-w-0 gap-3 wrap-anywhere tabular-nums">
          <div><dt>Прогноз поступлений за {formatMonth(month)}</dt><dd className="text-3xl font-bold">{money(plan.income)}</dd></div>
          <div><dt>{plan.spare < 0 ? 'Дефицит по плану' : 'После распределения по категориям'}</dt>
            <dd className={plan.spare < 0 ? 'text-lg font-bold text-destructive' : 'text-lg font-bold'}>{money(Math.abs(plan.spare))}</dd></div>
        </dl>
        {money(plan.income).length <= 10 && <Illustration name="income" className="size-20" />}
      </CardContent>
    </Card>}
    {section === 'calendar' && <Card className="px-4 py-1">
      <Disclosure title="Рабочие дни для прогноза"><WorkdaysTable /></Disclosure>
    </Card>}
    {section === 'statement' ? <StatementImport saving={busy} receiptOperationIds={receiptOperationIds} budget={budget} revision={revision} disabled={!editable || busy} onSave={onSave} />
    : requiresForecast ? <Card><CardContent className="grid gap-4">
          <p className="text-sm text-muted-foreground">Включи автоматический расчёт в разделе «Доход и остаток», чтобы редактировать эти параметры.</p>
          <div><Button variant="outline" onClick={() => onOpen('income')}>Открыть «Доход и остаток»</Button></div>
    </CardContent></Card> : section === 'leave' ? <LeavePlanner budget={budget} today={today} editable={editable} busy={busy} onSave={onSave} />
    : section === 'backup' ? <Card><CardContent className="grid gap-4">
      <div className="flex items-center gap-3">
        <Illustration name="purse" className="size-20" />
        <p>Сохрани бюджет и операции в файл, чтобы восстановить их на этом устройстве или перенести на другое.</p>
      </div>
          <div className="grid sm:flex sm:flex-wrap gap-2">
            <Button onClick={() => void exportFile()} disabled={!editable || exporting}><Download /> Экспорт JSON</Button>
            <Button variant="outline" onClick={() => fileInput.current?.click()} disabled={!editable}><Upload /> Открыть копию</Button>
            <input type="file" accept=".json,application/json" ref={fileInput} hidden onChange={readFile} />
          </div>
          <ResponsiveDialog open={!!pending} onClose={cancelRestore} busy={busy} title="Восстановление из копии"
            description="Файл заменит текущий бюджет и историю чеков. Копии старого формата содержат только бюджет.">
            {pending && <div className="grid gap-3">
              <StatusBadge tone="warning">Замена бюджета · операций в копии — {pending.budget.operations.length}</StatusBadge>
              {error && <Notice error>{error}</Notice>}
              <div className="grid sm:flex sm:justify-end gap-2">
                <Button variant="destructive-solid" loading={busy} disabled={!editable} onClick={restore}>Заменить бюджет</Button>
                <Button variant="outline" onClick={cancelRestore} disabled={busy}>Отмена</Button>
              </div>
            </div>}
          </ResponsiveDialog>
          {!pending && error && <Notice error>{error}</Notice>}
    </CardContent></Card> : section === 'account' ? <Card><CardContent className="grid gap-4">
      <div className="flex items-center gap-3">
        <UserRound className="size-12 shrink-0 rounded-full bg-muted p-3" aria-hidden />
        <p>При выходе копия бюджета на этом устройстве удалится. Данные на сервере сохранятся.</p>
      </div>
      <div className="border-t border-border pt-4">
        <Button className="w-full sm:w-auto" variant="outline" disabled={busy} onClick={onLogout}><LogOut /> Выйти из аккаунта</Button>
      </div>
    </CardContent></Card> : <form key={`${section}-${revision}`} className="grid gap-4 text-sm" onSubmit={saveSettings}>
      {section === 'income' && <>
        {!forecast && <SegmentedControl<'automatic' | 'manual'> label="Способ расчёта плана"
          value={forecastMode ? 'automatic' : 'manual'} disabled={!editable}
          options={[['automatic', 'Авто'], ['manual', 'Ручной']]} onChange={value => setAutomatic(value === 'automatic')} />}
        <Card><CardContent>
              <Field label="Начальный остаток, ₽"><MoneyInput name="openingBalance" amount={budget.openingBalance} disabled={!editable} /></Field>
        </CardContent></Card>
        {forecastMode && <Card><CardContent className="grid gap-4">
          <h2 className="text-lg font-bold">Доходы</h2>
          <Field label="Месячный оклад до НДФЛ, ₽"><MoneyInput name="salary" amount={forecast?.salary} disabled={!editable} /></Field>
          <BonusFields forecast={forecast} editable={editable} />
          <p className="text-xs text-muted-foreground">Аванс — за первую половину месяца. Зарплата и премия — за предыдущий месяц.</p>
          <div className="border-t border-border pt-4">
                <Field label="НДФЛ для прогноза, %"><MoneyInput name="tax" amount={forecast?.tax ?? 1300} disabled={!editable} /></Field>
          </div>
        </CardContent></Card>}
      </>}
      {section === 'payments' && <>
        <Card tone="reserve"><CardContent className="flex items-center gap-3">
          {rentIcon ? <CategoryIcon id={rentIcon} className="size-16" /> : <Illustration name="reserve" className="size-16" />}
            <Field label="Аренда, ₽"><MoneyInput name="amount-rent" amount={rent.amount} disabled={!editable} /></Field>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-3">
          <CategoryIcon id={budget.categories.find(c => c.id === utilities.categoryId)?.icon ?? utilities.categoryId} className="size-16" />
            <Field label="ЖКУ, ₽"><MoneyInput name="amount-utilities" amount={utilities.amount} disabled={!editable} /></Field>
        </CardContent></Card>
        <Card tone="savings"><CardContent className="flex items-center gap-3">
          <Illustration name="savings" className="size-16" />
            <Field label="Цель накоплений в месяц, ₽"><MoneyInput name="savings" amount={forecast?.savings} disabled={!editable} /></Field>
            </CardContent></Card>
        <p className="px-1 text-sm text-muted-foreground">Резерв на аренду и накопления делятся между двумя выплатами.</p>
      </>}
      {section === 'limits' && <Card><CardContent>
        <p className="pb-2 text-muted-foreground">Обычные лимиты действуют каждый месяц. Для отдельного месяца измени лимит во вкладке «Бюджет».</p>
        <div className="divide-y divide-border">
          {categories.map(category => <label key={category.id} className="grid gap-2 py-3 min-[380px]:grid-cols-[1fr_8rem] min-[380px]:items-center">
            <span className="flex items-center gap-2 wrap-anywhere font-semibold"><CategoryIcon id={category.icon ?? category.id} />{category.name}{category.id !== 'other' && ', ₽'}</span>
              {category.id === 'other'
                ? <span className="text-sm text-muted-foreground">Автоматически за {formatMonth(month)} · {money(categoryTotals(budget, category, month).limit)}</span>
                : <MoneyInput name={`limit-${category.id}`} amount={category.limit} disabled={!editable} />}
          </label>)}
        </div>
      </CardContent></Card>}
      {section === 'manual' && <Card tone="balance"><CardContent className="grid gap-3">
        <h2 className="text-lg font-bold">Лимиты на период</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Лимит после зарплаты, ₽"><MoneyInput name="firstLimit" amount={budget.periodLimits[0]} disabled={!editable} /></Field>
              <Field label="Лимит после аванса, ₽"><MoneyInput name="secondLimit" amount={budget.periodLimits[1]} disabled={!editable} /></Field>
            </div>
            <p className="text-sm text-muted-foreground">Нулевой лимит оставляет доступную сумму без ограничения на период.</p>
      </CardContent></Card>}
      {(section === 'calendar' || section === 'manual') && templateGroups.map(({ title, icon: Icon, kinds }) => {
        const entries = (section === 'calendar' ? schedule : budget.templates).filter(item => kinds.includes(item.kind))
        if (!entries.length) return null
        return <Card key={title}><CardContent>
          <h2 className="mb-2 flex items-center gap-2 text-lg font-bold"><Icon className="size-5" aria-hidden />{title}</h2>
          <div className="divide-y divide-border">
            {entries.map(template => section === 'calendar' ?
              <div key={template.id} className="py-3"><ScheduleDay template={template}
                label={`${template.name}, число месяца`} disabled={!editable} /></div> :
              <fieldset key={template.id}
                className="grid min-w-0 items-end gap-2 py-3 sm:grid-cols-[1fr_7rem_10rem] sm:gap-4">
                <legend className="sr-only">{template.name}, {kindLabels[template.kind]} {template.day}-го</legend>
                <p className="self-center text-sm font-semibold">{template.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{template.day}-го</span></p>
                <ScheduleDay template={template} label="Число месяца" disabled={!editable} />
                <Field label="План, ₽"><MoneyInput name={`amount-${template.id}`} amount={template.amount} disabled={!editable} /></Field>
              </fieldset>)}
          </div>
        </CardContent></Card>
      })}
      {section === 'calendar' && <Card><CardContent className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-lg font-bold sm:col-span-2">Поправки к календарю</h2>
        <p id="calendar-help" className="text-xs text-muted-foreground sm:col-span-2">
          Праздники и переносы по РФ на 2026–2027 годы уже учтены. В другие годы действует обычная пятидневка.
          Зарплата и аванс в нерабочий день переносятся на предыдущий рабочий день.
          Если твой график отличается, введи даты по одной на строку в формате ГГГГ-ММ-ДД.
          Для месяцев вне таблицы Excel поправки меняют и суммы прогноза.
        </p>
            {calendarFields.map(({ name, label, working }) => <Field key={name} label={label}>
              <textarea name={name} className={`${controlClass} min-h-24`} rows={3} disabled={!editable}
                aria-describedby="calendar-help" defaultValue={Object.keys(forecast?.workdays ?? {}).sort()
                  .filter((date) => forecast?.workdays[date] === working).join('\n')} />
            </Field>)}
      </CardContent></Card>}
      {error && <Notice error>{error}</Notice>}
      <Button type="submit" className="sm:justify-self-start" loading={busy} disabled={!editable}>Сохранить настройки</Button>
    </form>}
  </div>
}

function ScheduleDay({ template, label, disabled }: { template: Template; label: string; disabled: boolean }) {
  return <Field label={label}>
    <Input type="number" inputMode="numeric" name={`day-${template.id}`} required
      min={template.id === 'advance' ? 16 : 1} max={template.id === 'salary' ? 15 : 31}
      defaultValue={template.day} disabled={disabled} />
  </Field>
}

const matchesKey = 'mobile-finance:statement-matches:v1'
function rememberedMatches() {
  return new Set((readLocal(matchesKey) ?? '').split(',').filter(key => /^[a-f0-9]{32}$/.test(key)))
}

function StatementImport({ saving, receiptOperationIds, budget, revision, disabled, onSave }: {
  receiptOperationIds?: string[]
  budget: Budget; revision: number; disabled: boolean; saving: boolean; onSave: (budget: Budget) => Promise<void>
}) {
  const file = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [batch, setBatch] = useState<{ rows: Draft[]; revision: number; verified?: boolean }>()
  const selected = batch?.rows.filter(row => row.selected).map(row => row.operation) ?? []
  const stale = batch && batch.revision !== revision

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target.files?.[0]
    event.target.value = ''
    if (!input) return
    setLoading(true)
    setError('')
    setSuccess('')
    try {
      if (input.size > 10 * 1024 * 1024) throw new Error('Выбери файл до 10 МБ.')
      const statement = input.name.toLowerCase().endsWith('.pdf')
        ? await readPdf(await input.arrayBuffer()) : readTransactions(await input.text())
      setBatch({ rows: preview(statement.entries, budget, rememberedMatches()), verified: statement.verified, revision })
    } catch (failure) {
      setError(failure instanceof Error && /^[А-Я]/.test(failure.message)
        ? failure.message : 'Не удалось прочитать файл. Проверь формат JSON или выбери PDF без пароля.')
    } finally {
      setLoading(false)
    }
  }

  async function save() {
    if (!batch || disabled || warning) return
    setError('')
    try {
      if (selected.length) await onSave({ ...budget, operations: [...budget.operations, ...selected] })
      const remembered = rememberedMatches()
      for (const row of matched) {
        const original = row.candidates.find(op => op.id === row.matchedId)!
        remembered.add(matchKey(row.operation.id, original))
      }
      let message = 'Добавлено операций — ' + selected.length
      if (matched.length) {
        const value = [...remembered].slice(-10000).join(',')
        writeLocal(matchesKey, value)
        message += '. Подтверждено совпадений — ' + matched.length
        if (readLocal(matchesKey) !== value) message += '. Браузер не смог запомнить выбор.'
      }
      setSuccess(message)
      setBatch(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить операции.')
    }
  }

  function update(index: number, patch: Partial<Draft>) {
    setBatch(current => current && ({ ...current, rows: current.rows.map((r, i) => i === index ? { ...r, ...patch } : r) }))
  }

  if (!batch) return <Card><CardContent className="grid gap-4 text-sm">
    {success && <Notice success>{success}</Notice>}
    <p>Выбери выписку Сбера в PDF или список операций в JSON до 10 МБ. Файл останется на устройстве.
      Перед сохранением можно проверить каждую операцию.</p>
    <Disclosure title="Как подготовить JSON">
      <p>Укажи сумму в рублях для type или в копейках для kind. Для поступлений используй income.</p>
      <pre className="mt-2 whitespace-pre-wrap wrap-anywhere text-xs">{JSON.stringify([
        { date: '2026-01-15', type: 'expense', amount: 125.5, category: 'Продукты', comment: 'Магазин' },
        { date: '2026-01-16', kind: 'income', amount: 10000, note: 'Возврат' },
      ], null, 2)}</pre>
    </Disclosure>
    <input ref={file} type="file" hidden accept=".pdf,.json,application/pdf,application/json" onChange={openFile} />
    <Button disabled={disabled} loading={loading} onClick={() => file.current?.click()}>{!loading && <Upload />}
      {loading ? 'Читаю файл…' : 'Выбрать файл'}</Button>
    {error && <Notice error>{error}</Notice>}
  </CardContent></Card>

  const comparisons = batch.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.candidates.length)
  const matched = batch.rows.filter(row => row.matchedId)
  const used = new Set(matched.map(row => row.matchedId))
  const remaining = comparisons.filter(({ row }) => !row.reviewed).length
  const warning = stale ? 'Бюджет изменился. Отмени импорт и выбери файл заново.' :
    batch.verified === false ? 'Итоги не совпали с выпиской. Импорт остановлен, чтобы избежать ошибок.' :
    remaining ? 'Осталось проверить совпадений — ' + remaining :
    selected.some(o => o.kind === 'expense' && !o.categoryId) ? 'Выбери категории всех отмеченных расходов.' :
    selected.length + budget.operations.length > 10000 ? 'В бюджете может быть до 10 000 операций.' : ''
  return <div className="grid gap-4 text-sm">
    {batch.verified && <Notice success>Поступления и списания совпали с итогами выписки.</Notice>}
    {comparisons.length > 0 && <section className="grid gap-3" aria-labelledby="matches-heading">
      <h2 id="matches-heading" className="text-xl font-bold">Возможные дубли ({comparisons.length})</h2>
      <p>Даты и суммы близки. Если это одна операция, сохраним запись из приложения и запомним выбор в этом браузере.</p>
      {comparisons.map(({ row, index }) => <Card key={index}><CardContent>
        <fieldset disabled={disabled} className="grid min-w-0 gap-2 wrap-anywhere">
          <legend className="mb-1 font-semibold">В выписке · {row.operation.date} {row.time}</legend>
          <p>{row.operation.note || row.source || kindLabels[row.operation.kind]} · <strong className="tabular-nums">
            {row.operation.kind === 'income' ? '+' : '−'}{money(row.operation.amount)}</strong></p>
          <p className="mt-1 font-semibold">Уже в приложении</p>
          {row.candidates.map(op => {
            const taken = used.has(op.id) && row.matchedId !== op.id
            const title = budget.templates.find(t => t.id === op.event?.templateId)?.name
            return <label key={op.id} className="grid gap-1 rounded-lg bg-muted p-3">
              <span>{title || op.note || kindLabels[op.kind]} · {op.date} · {money(op.amount)}</span>
              {receiptOperationIds?.includes(op.id) && <span className="font-medium">Есть чек</span>}
              {title && op.note && op.note !== title && <span className="text-muted-foreground">{op.note}</span>}
              <span className="flex min-h-11 items-center gap-2 font-medium">
                <input type="radio" name={'match-' + index} className="size-5 shrink-0 accent-primary"
                  checked={row.matchedId === op.id} disabled={taken}
                  onChange={() => update(index, { matchedId: op.id, reviewed: true, selected: false })} />
                {taken ? 'Уже сопоставлено с другой строкой' : 'Это одна операция'}
              </span>
            </label>
          })}
          <label className="flex min-h-11 items-center gap-2 font-medium">
            <input type="radio" name={'match-' + index} className="size-5 shrink-0 accent-primary"
              checked={row.selected} onChange={() => update(index, { matchedId: undefined, reviewed: true, selected: true })} />
            Это другая операция — добавить
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name={'match-' + index} className="size-5 shrink-0 accent-primary"
              checked={!!row.reviewed && !row.selected && !row.matchedId}
              onChange={() => update(index, { matchedId: undefined, reviewed: true, selected: false })} />
            Пропустить в этот раз
          </label>
          {row.selected && row.operation.kind === 'expense' && <select className={controlClass}
            aria-label={'Категория расхода №' + (index + 1)} value={row.operation.categoryId ?? ''}
            onChange={e => update(index, { operation: { ...row.operation, categoryId: e.target.value } })}>
            <option value="" disabled>Выбери категорию</option>
            {budget.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>}
        </fieldset>
      </CardContent></Card>)}
    </section>}
    <p aria-live="polite">Выбрано {selected.length} из {batch.rows.length}. Совпадений подтверждено — {matched.length}.</p>
    <Card className="divide-y divide-border px-4">
      {batch.rows.map(({ operation: op, selected, time, source, reason, duplicate, candidates }, index) => !candidates.length &&
        <div key={index} className="grid min-w-0 gap-2 py-3">
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={selected}
              disabled={disabled || duplicate} onChange={e => update(index, { selected: e.target.checked })} />
            <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
              <span className="font-medium">{op.note || kindLabels[op.kind]}</span>
              <span className="text-xs text-muted-foreground">{op.date} {time} {source && ' · ' + source}</span>
              {reason && <span className="text-xs font-medium">{reason}</span>}
            </span>
            <span className={'max-w-[45%] text-right font-semibold tabular-nums ' + (op.kind === 'income' ? 'text-success' : 'text-destructive')}>
              {op.kind === 'income' ? '+' : '−'}{money(op.amount)}
            </span>
          </label>
          {selected && op.kind === 'expense' && <select className={controlClass} disabled={disabled}
            aria-label={'Категория расхода №' + (index + 1)} value={op.categoryId ?? ''}
            onChange={e => update(index, { operation: { ...op, categoryId: e.target.value } })}>
            <option value="" disabled>Выбери категорию</option>
            {budget.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>}
        </div>)}
    </Card>
    {(warning || error) && <Notice error>{warning || error}</Notice>}
    <Button loading={saving} disabled={disabled || !!warning || (!selected.length && !matched.length)} onClick={save}>
      {selected.length ? 'Добавить операции (' + selected.length + ')' : 'Сохранить совпадения'}
    </Button>
    <Button variant="outline" disabled={loading} onClick={() => { setBatch(undefined); setError('') }}>Отменить импорт</Button>
  </div>
}

function WorkdaysTable() {
  return <table className="w-full text-sm">
    <caption className="pb-2 text-left font-semibold">Рабочие дни для прогноза из Excel</caption>
    <thead className="text-muted-foreground">
      <tr>
        <th scope="col" className="py-1.5 text-left font-medium">Месяц</th>
        <th scope="col" className="px-1 py-1.5 text-right font-medium">Всего</th>
        <th scope="col" className="px-1 py-1.5 text-right font-medium">1–15</th>
      </tr>
    </thead>
    <tbody className="divide-y divide-border border-t border-border">
      {Array.from(workbookWorkdays, ([month, { total, first }]) => <tr key={month}>
        <th scope="row" className="py-1.5 text-left font-normal first-letter:uppercase">{formatMonth(month)}</th>
        <td className="px-1 py-1.5 text-right tabular-nums">{total}</td>
        <td className="px-1 py-1.5 text-right tabular-nums">{first}</td>
      </tr>)}
    </tbody>
  </table>
}
