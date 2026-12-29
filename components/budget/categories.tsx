import { CategoryIcon, Disclosure, SegmentedControl } from './presentation'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ChevronRight, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { canDeleteCategory, deleteCategory, iconLabels, budgetHistory, categoryTotals, eventsForMonth, fixedExpenseTemplate, formatMonth, isExpense, money, monthlyComparison, parseMoney, payoutPlanThrough, scheduledDate, type Budget, type Category } from '@/lib/budget'
import { createId } from '@/lib/client'
import { cn } from '@/lib/utils'
import { Field, MoneyInput, Notice, Select } from './controls'
import { MonthPicker, useMonthTransition } from './navigation'

export function Categories({ budget, month: selectedMonth, setMonth, today, planDate, editable, busy, onSave }: {
  budget: Budget
  month: string
  setMonth: (month: string) => void
  today: string
  planDate: string
  editable: boolean
  busy: boolean
  onSave: (budget: Budget) => Promise<void>
}) {
  const [selected, setSelected] = useState<Category | 'new' | null>(null)
  const [error, setError] = useState('')
  const [view, setView] = useState<'month' | 'all'>('month')
  const reportHeading = useRef<HTMLHeadingElement>(null)
  const [deleting, setDeleting] = useState(false)
  const { categories } = budget
  const transition = useMonthTransition(selectedMonth, changeMonth)
  const month = transition.visibleMonth
  const comparison = view === 'month' ? monthlyComparison(budget, month, today) : null
  const monthEnd = scheduledDate(month, 31)
  const rows = categories.map((category) => ({ category, total: categoryTotals(budget, category, month) }))
  const totals = rows.reduce((result, { total }) => ({ limit: result.limit + total.limit, spent: result.spent + total.spent }), { limit: 0, spent: 0 })
  const remaining = totals.limit - totals.spent

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      if (deleting && category) {
        await onSave(deleteCategory(budget, category.id, String(form.get('target'))))
        close()
        return
      }
      const name = String(form.get('name')).trim()
      if (!name) throw new Error('Введи название категории.')
      const current = selected === 'new' ? undefined : selected
      const limit = current && (fixed || automatic) ? current.limit : parseMoney(String(form.get('defaultLimit')))
      const monthOverride = String(form.get('monthlyLimit') ?? '').trim()
      const savedCategory = { id: current?.id ?? createId(), name, limit, icon: form.get('icon') as Category['icon'] }
      const monthLimits = { ...budget.monthlyLimits[month] }
      if (monthOverride) monthLimits[savedCategory.id] = parseMoney(monthOverride)
      else delete monthLimits[savedCategory.id]
      await onSave({
        ...budget,
        categories: current ? categories.map((entry) => entry.id === savedCategory.id ? savedCategory : entry) : [...categories, savedCategory],
        monthlyLimits: { ...budget.monthlyLimits, [month]: monthLimits },
      })
      setSelected(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить категорию.')
    }
  }

  const category = selected && selected !== 'new' ? selected : null
  const automatic = category?.id === 'other'
  const template = category && fixedExpenseTemplate(budget, category.id)
  const fixed = template && (budget.forecast || template.amount > 0) ? template : undefined
  const defaultIcon = category?.icon ?? (category && Object.hasOwn(iconLabels, category.id) ? category.id : 'other')
  const override = category ? budget.monthlyLimits[month]?.[category.id] : undefined
  const close = () => { setDeleting(false); setSelected(null); setError('') }

  function changeMonth(next: string) {
    close()
    setMonth(next)
  }

  function openReport(next: string) {
    changeMonth(next)
    setView('month')
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0 })
      reportHeading.current?.focus({ preventScroll: true })
    })
  }

  return <div className="grid min-w-0 gap-4">
    <SegmentedControl<'month' | 'all'> label="Период отчёта" value={view} onChange={setView}
      options={[['month', 'Месяц'], ['all', 'Все месяцы']]} />
    {!comparison ? <BudgetHistory budget={budget} today={today} planDate={planDate} onOpenMonth={openReport} /> : <>
      <MonthPicker {...transition.picker} />
      <div {...transition.region} inert={transition.leaving}>
        <div className="month-height month-fade grid min-w-0 content-start gap-4">
          <h2 className="sr-only" ref={reportHeading} tabIndex={-1}>Сводка за {formatMonth(month)}</h2>
          <BudgetSummary plan={payoutPlanThrough(budget, month, planDate < monthEnd ? planDate : monthEnd)}
            actual={comparison.actual} label="Сводка за месяц" />
          <PlanFactDetails {...comparison} label="План и факт за месяц">
            <EventComparison budget={budget} month={month} today={today} />
          </PlanFactDetails>
          <Card aria-labelledby="category-limits-heading">
            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle id="category-limits-heading">Лимиты категорий</CardTitle>
              <Button onClick={() => { setError(''); setSelected('new') }} disabled={!editable}><Plus /> Категория</Button>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid gap-2 border-b border-border pb-4">
                <p className={cn('text-sm font-medium', remaining < 0 && 'text-destructive')}>
                  {remaining < 0 ? 'Перерасход' : 'Остаток по лимитам'}
                  <strong className="block wrap-anywhere text-2xl tabular-nums">{money(Math.abs(remaining))}</strong>
                </p>
                <p className="wrap-anywhere text-xs text-muted-foreground tabular-nums">Потрачено {money(totals.spent)} из {money(totals.limit)}</p>
                <Progress value={totals.spent} max={totals.limit} aria-label="Использованный лимит по всем категориям"
                  aria-valuetext={`${money(totals.spent)} из ${money(totals.limit)}`} />
              </div>
              {comparison.plan.spare < 0 && <p role="status" className="pt-3 text-sm font-medium text-destructive">Лимиты и накопления превышают месячный доход на {money(-comparison.plan.spare)}. Лимит «Прочего» — 0 ₽.</p>}
              <ul className="divide-y divide-border">
                {rows.map(({ category, total }) => <CategoryRow key={category.id} category={category} total={total}
                  editable={editable && !selected} onEdit={() => { setError(''); setSelected(category) }} />)}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
      <ResponsiveDialog open={!!selected} onClose={close} busy={busy} title={deleting ? 'Удалить категорию?' : category ? 'Редактирование категории' : 'Новая категория'}>
        {selected &&
          <form key={category?.id ?? 'new'} onSubmit={submit} className="grid gap-4" noValidate={deleting}>
            {deleting && category && <>
              <p className="wrap-anywhere text-sm">«{category.name}» и её лимиты за все месяцы будут удалены. Расходов для переноса: {budget.operations.filter(op => op.categoryId === category.id).length}.</p>
              <Field label="Перенести расходы в">
                <Select name="target" defaultValue="other" autoFocus disabled={!editable}>
                  {categories.filter(c => c.id !== category.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            </>}
            <fieldset disabled={deleting || !editable} className={deleting ? 'hidden' : 'grid min-w-0 gap-4'}>
            <Field label="Название"><Input name="name" defaultValue={category?.name} maxLength={80} required disabled={!editable} /></Field>
            {automatic ? <p className="text-sm text-muted-foreground">Лимит за {formatMonth(month)} · {money(categoryTotals(budget, category, month).limit)}. Из зарплаты за месяц на руки вычитаются накопления и лимиты остальных категорий. Переносы выплат на лимит не влияют.</p>
              : <div className="grid gap-4 sm:grid-cols-2">
              {fixed ? <p className="self-center text-sm text-muted-foreground">Обычный лимит задан в «Платежи и накопления» · <strong>{money(fixed.amount)}</strong></p>
                : <Field label="Обычный лимит, ₽"><MoneyInput name="defaultLimit" amount={category?.limit} disabled={!editable} /></Field>}
              <Field label={`Лимит на ${formatMonth(month)}, ₽`}>
                <Input name="monthlyLimit" inputMode="decimal" maxLength={12} disabled={!editable}
                  defaultValue={override === undefined ? '' : String(override / 100).replace('.', ',')} placeholder="Как обычный лимит" />
              </Field>
            </div>
            }
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">Иконка</legend>
              <div className="grid max-h-48 grid-cols-[repeat(auto-fit,minmax(2.75rem,1fr))] gap-1 overflow-y-auto p-1">
                {Object.entries(iconLabels).map(([id, label]) => <label key={id} title={label} className="relative grid cursor-pointer place-items-center">
                  <input type="radio" name="icon" value={id} defaultChecked={defaultIcon === id} aria-label={label} className="peer sr-only" />
                  <CategoryIcon id={id} className="bg-muted peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2" />
                </label>)}
              </div>
            </fieldset>
            </fieldset>
            {error && <Notice error>{error}</Notice>}
            <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
              {deleting ? <Button type="submit" variant="destructive-solid" disabled={!editable || busy}>Удалить и перенести</Button>
                : <Button type="submit" disabled={!editable}>Сохранить</Button>}
              <Button variant="outline" onClick={deleting ? () => { setDeleting(false); setError('') } : close} disabled={busy}>Отмена</Button>
              {!deleting && category && canDeleteCategory(budget, category.id) &&
                <Button variant="destructive" disabled={!editable} onClick={() => { setDeleting(true); setError('') }}>Удалить категорию</Button>}
            </div>
          </form>}
      </ResponsiveDialog>
    </>}
  </div>
}

function BudgetSummary({ plan, actual, label }: {
  plan: ReturnType<typeof payoutPlanThrough>
  actual: ReturnType<typeof monthlyComparison>['actual']
  label: string
}) {
  const income = actual?.income ?? 0
  const expenses = (actual?.expenses ?? 0) + (actual?.savings ?? 0)
  const balance = actual?.spare ?? 0
  const rows = [
    { title: 'Плановый доход', value: money(plan.income) },
    { title: 'Фактический доход', value: (income ? '+' : '') + money(income), color: income ? 'text-success' : undefined },
    { title: 'Фактические расходы', value: (expenses ? '−' : '') + money(expenses), color: expenses ? 'text-destructive' : undefined },
    { title: 'План накоплений', value: money(plan.savings) },
    { title: 'Фактически отложено', value: money(actual?.savings ?? 0) },
  ]
  return <Card className="min-w-0">
    <CardContent className="grid gap-3">
      <table aria-label={label} className="w-full table-fixed text-[13px] min-[360px]:text-sm">
        <tbody className="divide-y divide-border">
          {rows.map(({ title, value, color }) => <tr key={title}>
            <th scope="row" className="w-[56%] py-2.5 pr-1 text-left font-normal">{title}</th>
            <td className={cn('wrap-anywhere text-right font-semibold tabular-nums', color)}>{value}</td>
          </tr>)}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <th scope="row" className="rounded-l-xl bg-amount-surface py-3 pl-2 text-left">Баланс операций</th>
            <td className={cn('rounded-r-xl bg-amount-surface pr-2 text-right wrap-anywhere tabular-nums', balance < 0 && 'text-destructive')}>
              {money(balance)}
            </td>
          </tr>
        </tfoot>
      </table>
      {!actual && <p className="text-xs text-muted-foreground">За этот период пока нет операций.</p>}
      <p className="text-xs text-muted-foreground">Расходы включают накопления. План пополняется по датам выплат. На главной дополнительно учтены остаток, обязательства и лимит.</p>
    </CardContent>
  </Card>
}

const historyColumns = [
  ['income', 'Поступления'], ['expenses', 'Расходы'], ['savings', 'В накопления'], ['spare', 'Свободный запас'],
] as const

const comparisonRows = [
  historyColumns[0], historyColumns[1], ['everyday', 'Повседневные расходы'],
  historyColumns[2], ['reserve', 'В резерв на аренду'], historyColumns[3],
] as const

type ComparisonRow = { id: string; title: string; plan: number; fact?: number; expense: boolean }

function Comparison({ rows, label }: { rows: ComparisonRow[]; label: string }) {
  return <div role="region" aria-label={label} tabIndex={0}
    className="min-w-0 overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring">
    <table aria-label={label} className="w-full text-xs sm:text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="sticky left-0 bg-card py-2 pr-1 text-left font-medium">Показатель</th>
          {['План', 'Факт', 'Разница'].map(title =>
            <th key={title} scope="col" className="py-2 pl-2 text-right font-medium">{title}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-border border-t border-border tabular-nums">
        {rows.map(({ id, title, plan, fact, expense }) => {
          const diff = fact === undefined ? null : fact - plan
          const bad = diff !== null && (expense ? diff > 0 : id === 'spare' && diff < 0)
          return <tr key={id}>
            <th scope="row" className="sticky left-0 w-[32%] min-w-22 bg-card py-2.5 pr-1 text-left wrap-anywhere font-medium">{title}</th>
            <td className="pl-2 text-right whitespace-nowrap text-muted-foreground">{money(plan)}</td>
            <td className={cn('pl-2 text-right font-semibold whitespace-nowrap', id === 'spare' && (fact ?? 0) < 0 && 'text-destructive')}>
              {fact === undefined ? '—' : money(fact)}
            </td>
            <td className={cn('pl-2 text-right whitespace-nowrap', bad && 'text-destructive', diff === 0 && 'text-success')}>
              {diff === null ? '—' : (diff > 0 ? '+' : '') + money(diff)}
            </td>
          </tr>
        })}
      </tbody>
    </table>
  </div>
}

function PlanFactDetails({ plan, actual, label, children }: ReturnType<typeof monthlyComparison> & { label: string; children?: ReactNode }) {
  return <Card className="px-4 py-1 sm:px-5">
    <Disclosure title="План и факт">
      <Comparison label={label} rows={comparisonRows.map(([key, title]) => ({
        id: key, title, plan: plan[key], fact: actual?.[key], expense: key === 'expenses' || key === 'everyday',
      }))} />
      <p className="text-xs text-muted-foreground">Разница — факт минус план. Свободный запас — поступления за вычетом расходов и накоплений.</p>
      {children}
    </Disclosure>
  </Card>
}

function EventComparison({ budget, month, today }: { budget: Budget; month: string; today: string }) {
  const events = eventsForMonth(budget, month).flatMap(({ template, operation }) =>
    operation && operation.date <= today && (!budget.startDate || operation.date >= budget.startDate) ? [{ template, operation }] : [])
  if (!events.length) return null

  const title = 'План и факт по выплатам и платежам'
  return <Disclosure title={title} className="border-t border-border">
    <Comparison label={title} rows={events.map(({ template, operation }) => ({
      id: template.id, title: template.name, plan: template.amount, fact: operation.amount, expense: isExpense(template.kind),
    }))} />
  </Disclosure>
}

function BudgetHistory({ budget, today, planDate, onOpenMonth }: {
  budget: Budget
  today: string
  planDate: string
  onOpenMonth: (month: string) => void
}) {
  const { reports, totals, payoutPlan } = budgetHistory(budget, today, planDate)
  return <>
    <h2 className="px-1 text-xl font-bold tracking-tight">Итоги за все месяцы</h2>
    <BudgetSummary plan={payoutPlan} actual={totals.actual} label="Итоги за все месяцы" />
    <PlanFactDetails {...totals} label="План и факт за все месяцы" />
    <Card className="min-w-0">
      <CardHeader className="px-4 sm:px-5">
        <CardTitle>История по месяцам</CardTitle>
        <p className="text-sm text-muted-foreground">В каждой ячейке сверху план, снизу факт. Выбери месяц, чтобы открыть отчёт.</p>
      </CardHeader>
      <CardContent className="p-4 sm:p-5">
        <div className="min-w-0 overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-ring" role="region"
          aria-label="История плана и факта по месяцам" tabIndex={0}>
          <table className="w-full min-w-[32rem] text-xs sm:text-sm" aria-label="План и факт по месяцам">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="sticky left-0 bg-card py-2 pr-2 text-left font-medium shadow-[1px_0_var(--border)]">Месяц</th>
                {historyColumns.map(([key, title]) => <th key={key} scope="col" className="px-2 py-2 text-right font-medium">{title}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-t border-border">
              {reports.map(({ month, plan, actual }) => <tr key={month}>
                <th scope="row" className="sticky left-0 bg-card py-1 text-left font-medium shadow-[1px_0_var(--border)]">
                  <Button variant="ghost" className="justify-start gap-0.5 px-1 text-xs sm:text-sm" onClick={() => onOpenMonth(month)}>
                    <span className="text-left first-letter:uppercase">{formatMonth(month)}</span><ChevronRight aria-hidden />
                  </Button>
                </th>
                {historyColumns.map(([key]) => <td key={key} className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                  <p className="text-xs text-muted-foreground">{money(plan[key])}</p>
                  <p className="font-medium">{actual ? money(actual[key]) : '—'}</p>
                </td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  </>
}

function CategoryRow({ category, total, editable, onEdit }: {
  category: Category
  total: ReturnType<typeof categoryTotals>
  editable: boolean
  onEdit: () => void
}) {
  const over = total.remaining < 0
  return <li className="grid gap-2 py-3">
    <div className="flex items-center gap-2">
      <CategoryIcon id={category.icon ?? category.id} />
      <div className="min-w-0 flex-1">
        <p className="wrap-anywhere font-semibold">{category.name}</p>
        <p className={cn('wrap-anywhere text-base font-bold tabular-nums', over && 'text-destructive')}>
          {over ? 'Перерасход' : 'Осталось'} {money(Math.abs(total.remaining))}
        </p>
      </div>
      <Button variant="ghost" size="icon" disabled={!editable} aria-label={`Изменить категорию «${category.name}»`} onClick={onEdit}><Pencil /></Button>
    </div>
      <Progress value={total.spent} max={total.limit} aria-label={`Использованный лимит — ${category.name}`}
        aria-valuetext={`${money(total.spent)} из ${money(total.limit)}`} />
    <p className="wrap-anywhere text-xs text-muted-foreground tabular-nums">
      Потрачено {money(total.spent)} из {money(total.limit)}
      {!over && total.limit > 0 && total.spent >= total.limit * 0.8 &&
        <span className="ml-1 font-semibold text-warning">{total.spent === total.limit ? 'Лимит исчерпан' : 'Осталось не больше 20%'}</span>}
    </p>
  </li>
}

