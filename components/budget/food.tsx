'use client'

import { cn } from '@/lib/utils'

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { ReceiptLink } from '@/lib/receipt-qr-link'
import { createPortal } from 'react-dom'
import { Button as GlassButton } from 'glisse'
import { Check, ListFilter, ScanLine } from 'lucide-react'
import { ReceiptSkeleton } from './loading'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { money, shiftMonth, type Budget, type Snapshot } from '@/lib/budget'
import { api, createId, readLocal, signoutKey, writeLocal } from '@/lib/client'
import {
  classify, prepareCatalog, redirectTypes, type CatalogImpact, groupItems, isWeightedItem, NONFOOD, productKey, REVIEW,
  type Classification, type Receipt, type ReceiptMonth, type SavedReceipt,
} from '@/lib/receipts'
import { MonthPicker, useMonthTransition } from './navigation'
import { CategoryIcon, Disclosure, SegmentedControl } from './presentation'
import { ReceiptScanner } from './receipt-scanner'
import { receiptMatches } from '@/lib/statement'

export const foodCacheKey = 'mobile-finance:food:v1'
type Preview = { receipt: Receipt; signature: string; expires: number }
type ProductRow = ReturnType<typeof groupItems>[number] & { date: string; store: string }
const quantity = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })

function ReceiptDate({ date }: { date: string }) {
  return <time dateTime={date}>{date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')}</time>
}

function readCache(): Record<string, ReceiptMonth> {
  try { return JSON.parse(readLocal(foodCacheKey) ?? '{}') } catch { return {} }
}

function cacheMonth(month: string, value: ReceiptMonth) {
  if (readLocal(signoutKey)) return
  const rest = Object.entries(readCache()).filter(([key, data]) => key !== month && data.revision === value.revision)
  writeLocal(foodCacheKey, JSON.stringify(Object.fromEntries([[month, value], ...rest.slice(0, 5)])))
}

function ReceiptAmount({ receipt }: { receipt: Receipt }) {
  return receipt.refund
    ? <span className="text-success">Возврат +{money(receipt.total)}</span>
    : <>{money(receipt.total)}</>
}

function rows(entries: SavedReceipt[]) {
  return entries.flatMap((entry) => groupItems(entry).map((item) => ({
    ...item, date: entry.receipt.date, store: entry.receipt.store,
  })))
}

function totalFood(data: ReceiptMonth | undefined) {
  return data && rows(data.entries).filter(({ type }) => type !== NONFOOD && type !== REVIEW)
    .reduce((sum, item) => sum + item.sum, 0)
}

function nameOf(id: string, catalog: Classification) {
  return id === NONFOOD ? 'Не еда' : id === REVIEW ? 'Требует проверки' : catalog.types.find((type) => type.id === id)?.name ?? 'Требует проверки'
}

function TypeSelect({ value, types, onChange, disabled, label }: {
  value: string; types: Classification['types']; onChange: (value: string) => void; disabled?: boolean; label: string
}) {
  return <NativeSelect value={value} aria-label={label} disabled={disabled}
    onChange={(event) => onChange(event.target.value)}>
    <option value={REVIEW}>Требует проверки</option><option value={NONFOOD}>Не еда</option>
    {types.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
  </NativeSelect>
}

function ItemLine({ item, onOpen }: { item: ProductRow; onOpen?: () => void }) {
  return <div className="flex items-start justify-between gap-3 py-2">
    <div className="min-w-0">
      {onOpen ? <button className="text-left font-medium underline decoration-border underline-offset-4" onClick={onOpen}>{item.name}</button>
        : <p className="font-medium">{item.name}</p>}
      <p className="text-sm text-muted-foreground"><ReceiptDate date={item.date} /> · {item.store}</p>
      <p className="text-sm text-muted-foreground">{quantity.format(item.quantity)} {isWeightedItem(item) ? 'кг' : 'шт.'} × {money(item.price)}</p>
    </div>
    <span className="shrink-0 tabular-nums">{money(item.sum)}</span>
  </div>
}

export function Food({ budget, revision, month, setMonth, online, editable, onWrite, openOperationId, onClearOperation, receiptLink, onLinkHandled, scanSlot, typesSlot }: {
  scanSlot: HTMLDivElement | null; typesSlot: HTMLDivElement | null
  receiptLink?: ReceiptLink; onLinkHandled: () => void
  budget: Budget; revision: number; month: string; setMonth: (month: string) => void; online: boolean; editable: boolean
  onWrite: (action: Record<string, unknown>) => Promise<Snapshot>; openOperationId?: string; onClearOperation: () => void
}) {
  const [view, setView] = useState<'summary' | 'history'>(openOperationId ? 'history' : 'summary')
  const [months, setMonths] = useState(readCache)
  const [loaded, setLoaded] = useState('')
  const [retry, setRetry] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [scan, setScan] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [picked, setPicked] = useState<string[]>([])
  const [operationId, setOperationId] = useState<string>()
  const [detail, setDetail] = useState('')
  const [editing, setEditing] = useState(false)
  const [applyHistory, setApplyHistory] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [product, setProduct] = useState<ProductRow>()
  const [priceHistory, setPriceHistory] = useState<ProductRow[]>()
  const [priceError, setPriceError] = useState('')
  const [manage, setManage] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const previousMonth = shiftMonth(month, -1)

  useEffect(() => {
    if (!online) return
    let cancelled = false
    const fetchMonth = (key: string) => api<ReceiptMonth>('/api/receipts?month=' + key)
      .then((result) => {
        if (cancelled || readLocal(signoutKey)) return
        setMonths((value) => ({ ...value, [key]: result }))
        cacheMonth(key, result)
        if (key === month) {
          setLoaded(key)
          setLoadError('')
        }
      })
    void fetchMonth(month).catch((failure) => {
      if (!cancelled) setLoadError(failure instanceof Error ? failure.message : 'История недоступна.')
    })
    void fetchMonth(previousMonth).catch(() => undefined)
    return () => { cancelled = true }
  }, [online, month, previousMonth, revision, retry])

  const transition = useMonthTransition(month, next => {
    closeDetail()
    setLoadError('')
    setMonth(next)
  }, !online || !!months[month] || !!loadError)
  const { visibleMonth, leaving, placeholder } = transition
  const monthData = months[visibleMonth]
  const catalog = monthData?.catalog
  const sortedTypes = useMemo(() => [...(catalog?.types ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ru')), [catalog?.types])
  const entries = monthData?.entries ?? []
  const selected = entries.find((entry) => entry.receipt.id === detail || entry.operationId === openOperationId)
  const canWrite = Boolean(!leaving && editable && catalog && !busy && monthData?.revision === revision)
  const itemRows = rows(entries)
  const foodTotal = totalFood(monthData) ?? 0
  const priorData = months[shiftMonth(visibleMonth, -1)]
  const previousTotal = (!online || priorData?.revision === monthData?.revision) ? totalFood(priorData) : undefined
  const totals = new Map<string, number>()
  for (const { type, sum } of itemRows) {
    if (type !== NONFOOD && type !== REVIEW) totals.set(type, (totals.get(type) ?? 0) + sum)
  }
  const hasNegativeType = [...totals.values()].some(value => value < 0)
  const pendingTotal = itemRows.filter(({ type }) => type === REVIEW).reduce((sum, item) => sum + item.sum, 0)
  const linked = new Set(monthData?.linkedOperationIds)
  const manual = budget.operations.filter((op) =>
    op.kind === 'expense' && op.date.startsWith(visibleMonth) && op.categoryId === 'food' && !linked.has(op.id),
  ).reduce((sum, op) => sum + op.amount, 0)

  async function run(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await work() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Действие не выполнено.') }
    finally { setBusy(false) }
  }

  function beginScan() {
    setError('')
    setPreview(undefined)
    setScan(true)
  }

  function openProduct(item: ProductRow) {
    setProduct(item)
    setPriceHistory(undefined)
    setPriceError('')
  }

  useEffect(() => {
    if (!product || !online) return
    let cancelled = false
    void api<ProductRow[]>('/api/receipts?product=' + encodeURIComponent(product.name)).then((result) => {
      if (!cancelled) setPriceHistory(result)
    }).catch(() => {
      if (!cancelled) setPriceError('Не удалось получить историю цен.')
    })
    return () => { cancelled = true }
  }, [product, online])

  function closeDetail() {
    setDetail('')
    onClearOperation()
    setConfirmDelete(false)
    setEditing(false)
    setError('')
  }

  async function lookup(qrraw: string) {
    await run(async () => {
      const result = await api<Preview | { existing: { id: string; date: string } }>('/api/receipts/lookup', 'POST', { qrraw }, 25_000)
      if ('existing' in result) {
        setScan(false)
        setView('history')
        setMonth(result.existing.date.slice(0, 7))
        setDetail(result.existing.id)
        return
      }
      if (!catalog) throw new Error('Сначала загрузи справочник типов.')
      setPreview(result)
      setPicked(result.receipt.items.map(({ name }) => classify(name, catalog)))
      const matches = receiptMatches(budget.operations, linked, result.receipt)
      setOperationId(matches.length === 1 ? matches[0].id : matches.length ? undefined : '')
    })
  }

  const matchingOperations = preview ? receiptMatches(budget.operations, linked, preview.receipt) : []
  const openLink = useEffectEvent((qr: string) => {
    onLinkHandled()
    beginScan()
    void lookup(qr)
  })

  useEffect(() => {
    if (!receiptLink?.qr || !canWrite || loaded !== month || scan || selected || product || manage) return
    openLink(receiptLink.qr)
  }, [receiptLink, canWrite, loaded, month, scan, selected, product, manage])
  const validChoice = operationId === '' || matchingOperations.some(op => op.id === operationId)

  function assignType(receipt: Receipt, index: number, type: string) {
    const key = productKey(receipt.items[index].name)
    setPicked((current) => current.map((value, i) => productKey(receipt.items[i].name) === key ? type : value))
  }

  const historyQuery = productKey(query)
  return <div className="grid gap-4">
    {scanSlot && createPortal(
      <GlassButton type="button" className="glass-add glass-scan" icon={<ScanLine aria-hidden />}
        aria-label="Сканировать чек" title="Сканировать чек" disabled={!canWrite} onClick={beginScan} />, scanSlot)}
    {typesSlot && createPortal(
      <GlassButton type="button" className="glass-add" icon={<ListFilter aria-hidden />}
        aria-label="Типы продуктов" title="Типы продуктов" disabled={!canWrite}
        onClick={() => { setError(''); setManage(true) }} />, typesSlot)}
    <MonthPicker {...transition.picker} />
    <SegmentedControl<'summary' | 'history'> label="Просмотр чеков" value={view} onChange={setView}
      options={[['summary', 'По типам'], ['history', 'История чеков']]} />
    {!leaving && loadError && <p role="alert" className="text-destructive">{loadError} <Button variant="outline" onClick={() => { setLoadError(''); setRetry((value) => value + 1) }}>Повторить</Button></p>}
    {receiptLink?.qr === null && <p role="alert" className="text-destructive">
      В ссылке нет корректного QR-кода чека. Отсканируй чек ещё раз.
      <Button variant="outline" onClick={onLinkHandled}>Закрыть</Button>
    </p>}
    {receiptLink?.qr && !online && <p role="status">Чек загрузится при подключении к интернету. Оставь раздел открытым.</p>}
    <div {...transition.region}>
      <div className="month-height relative min-w-0">
        {placeholder && <div aria-hidden={!leaving}
          className={cn('month-placeholder pointer-events-none opacity-0', !leaving && 'absolute inset-0 overflow-clip')}>
          <ReceiptSkeleton view={view} delayed={false} />
        </div>}
        <div inert={leaving} className={cn('month-fade min-w-0 gap-4', placeholder && leaving ? 'hidden' : 'grid')}>
          {!monthData && !loadError && !leaving && (online ? <ReceiptSkeleton view={view} /> : <p role="status">За этот месяц нет сохранённой офлайн-копии.</p>)}
          {catalog && view === 'summary' && <>
            <Card className="loaded gap-1 p-4">
              <h2 className="font-semibold">Продукты по чекам</h2>
              <p className="text-3xl font-bold tabular-nums">{money(foodTotal)}</p>
              {previousTotal !== undefined && <p className="text-muted-foreground">К прошлому месяцу {foodTotal > previousTotal ? '+' : ''}{money(foodTotal - previousTotal)}</p>}
              {manual > 0 && <p>Без детализации · {money(manual)}</p>}
              {itemRows.some(item => item.type === REVIEW) && <p>Требует проверки · {money(pendingTotal)}</p>}
            </Card>
            {totals.size === 0 && <p className="text-muted-foreground">В этом месяце пока нет продуктов с назначенным типом.</p>}
            {[...totals].sort((a, b) => b[1] - a[1] || nameOf(a[0], catalog).localeCompare(nameOf(b[0], catalog), 'ru')).map(([type, sum]) =>
              <Card key={type} className="loaded px-4 py-2">
                <Disclosure animated title={<span className="flex min-w-0 flex-1 items-center gap-3 py-1">
                  <CategoryIcon id={type} variant="food" />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="wrap-anywhere">{nameOf(type, catalog)}</span>
                    <span className="wrap-anywhere text-sm font-medium tabular-nums">
                      {money(sum)} {foodTotal > 0 && !hasNegativeType && <span className="text-muted-foreground">· {percent.format(sum / foodTotal)}</span>}
                    </span>
                  </span>
                </span>}>
                  <div className="divide-y divide-border">{itemRows.filter((item) => item.type === type).map((item, index) =>
                    <ItemLine key={index} item={item} onOpen={() => openProduct(item)} />)}</div>
                </Disclosure>
              </Card>)}
          </>}
          {catalog && view === 'history' && <>
            <Input aria-label="Поиск по чекам за месяц" placeholder="Товар или магазин" value={query} onChange={(event) => setQuery(event.target.value)} />
            {entries.filter(({ receipt }) => !historyQuery || productKey(receipt.store).includes(historyQuery) ||
              receipt.items.some(({ name }) => productKey(name).includes(historyQuery))).map(({ receipt, types }) =>
              <Card key={receipt.id} className="loaded p-0">
                <Button variant="ghost" className="h-auto min-h-16 w-full justify-between px-4 py-2 text-left whitespace-normal"
                  onClick={() => { onClearOperation(); setDetail(receipt.id); setError('') }}>
                  <span>{receipt.store}<br /><span className="text-muted-foreground"><ReceiptDate date={receipt.date} /> · {receipt.items.length} поз.{types.includes(REVIEW) ? ' · Требует проверки' : ''}</span></span>
                  <span className="text-right tabular-nums"><ReceiptAmount receipt={receipt} /></span>
                </Button>
              </Card>)}
            {!entries.length && <p className="text-muted-foreground">За этот месяц нет чеков.</p>}
            {openOperationId && loaded === month && !selected && <p role="status">Для этой операции чек не найден.</p>}
          </>}
        </div>
      </div>
    </div>
    <ResponsiveDialog open={scan} onClose={() => { setScan(false); setError('') }} busy={busy}
      title={preview?.receipt.refund ? 'Проверь чек возврата' : preview ? 'Проверь чек' : 'Сканировать чек'}>
      {preview && catalog ? <div className="grid grid-cols-1 gap-3 wrap-anywhere">
        <p>{preview.receipt.store} · <ReceiptDate date={preview.receipt.date} /> · <strong><ReceiptAmount receipt={preview.receipt} /></strong></p>
        <div className="divide-y divide-border">
          {preview.receipt.items.map((item, index) => <div key={index} className="grid grid-cols-1 gap-1 py-2">
            <p>{item.name} · {money(item.sum)}</p>
            <p className="text-sm text-muted-foreground">{quantity.format(item.quantity)} × {money(item.price)}</p>
            <TypeSelect value={picked[index]} types={sortedTypes} disabled={busy} label={'Тип · ' + item.name}
              onChange={(type) => assignType(preview.receipt, index, type)} />
          </div>)}
        </div>
        {matchingOperations.length > 0 && <label className="grid grid-cols-1 gap-1">Связать с расходом
          <NativeSelect disabled={busy} value={validChoice ? operationId || 'new:' : ''} onChange={(event) =>
            setOperationId(event.target.value === 'new:' ? '' : event.target.value)}>
            <option value="" disabled>Выбери расход</option>
            {matchingOperations.map((op, index) => <option value={op.id} key={op.id}>
              {index + 1}. {op.note || 'Расход'} · {budget.categories.find(c => c.id === op.categoryId)?.name} · {money(op.amount)}
            </option>)}
            <option value="new:">Это другая покупка — создать расход</option>
          </NativeSelect>
        </label>}
        {!matchingOperations.length && !validChoice && <p role="alert">Расход изменился. Запроси чек ещё раз.</p>}
        <Button loading={busy} disabled={!canWrite || !validChoice} onClick={() => void run(async () => {
          await onWrite({ action: 'save', ...preview, types: picked, operationId: operationId || undefined })
          setScan(false)
          setMonth(preview.receipt.date.slice(0, 7))
          setView('history')
          setDetail(preview.receipt.id)
        })}>{preview.receipt.refund ? 'Сохранить возврат' : operationId === '' ? 'Сохранить чек и создать расход' : 'Привязать чек к расходу'}</Button>
        <Button variant="outline" disabled={busy} onClick={() => { setPreview(undefined); setError('') }}>Другой QR-код</Button>
      </div> : scan && <ReceiptScanner onRead={(value) => void lookup(value)} busy={busy} />}
      {scan && error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
    </ResponsiveDialog>
    <ResponsiveDialog open={Boolean(selected && catalog)} onClose={closeDetail} busy={busy} title={selected?.receipt.store ?? 'Чек'}>
      {selected && catalog && <div className="grid grid-cols-1 gap-3 wrap-anywhere">
        <p><ReceiptDate date={selected.receipt.date} /> · {selected.receipt.time} · <strong><ReceiptAmount receipt={selected.receipt} /></strong></p>
        <p className="text-sm text-muted-foreground">
          Продукты · {money(totalFood({ entries: [selected], catalog, linkedOperationIds: [], revision }) ?? 0)}
          {' · Не еда · '}{money(selected.receipt.items.reduce((sum, item, i) => selected.types[i] === NONFOOD ? sum + (selected.receipt.refund ? -item.sum : item.sum) : sum, 0))}
          {selected.types.includes(REVIEW) && ' · Есть позиции для проверки'}
        </p>
        {editing ? <div className="divide-y divide-border">
          {selected.receipt.items.map((item, index) => <div key={index} className="grid grid-cols-1 gap-1 py-2">
            <p>{item.name} · {money(item.sum)}</p>
            <TypeSelect value={picked[index]} types={sortedTypes} disabled={busy} label={'Тип · ' + item.name}
              onChange={(type) => assignType(selected.receipt, index, type)} />
          </div>)}
        </div> : <div className="divide-y divide-border">
          {rows([selected]).map((item, index) => <div key={index}>
            <ItemLine item={item} />
            <p className="pb-2 text-sm text-muted-foreground">{nameOf(item.type, catalog)}</p>
          </div>)}
        </div>}
        {editing ? <>
          <label className="flex items-center gap-2"><input type="checkbox" checked={applyHistory}
            onChange={(event) => setApplyHistory(event.target.checked)} /> Применить ко всей истории</label>
          <Button loading={busy} disabled={!canWrite} onClick={() => void run(async () => {
            await onWrite({ action: 'edit', id: selected.receipt.id, types: picked, applyHistory })
            setEditing(false)
          })}>Сохранить типы</Button>
          <Button variant="outline" disabled={busy} onClick={() => setEditing(false)}>Отмена</Button>
        </> : !confirmDelete && <>
          <Button variant="outline" disabled={!canWrite} onClick={() => {
            setPicked(selected.types); setEditing(true); setApplyHistory(false); setError('')
          }}>Изменить типы</Button>
          <Button variant="outline" disabled={!canWrite} onClick={() => { setConfirmDelete(true); setError('') }}>Удалить чек</Button>
        </>}
        {confirmDelete && <div className="grid gap-2 rounded-xl border border-border p-3">
          <p>{selected.receipt.refund ? 'Удалить чек вместе с возвратом?' : 'Что сделать со связанным расходом?'}</p>
          {(selected.receipt.refund ? [false] : [true, false]).map((keepOperation) => <Button key={String(keepOperation)} variant={keepOperation ? 'outline' : 'destructive-solid'}
            disabled={!canWrite} onClick={() => void run(async () => {
              await onWrite({ action: 'delete', id: selected.receipt.id, keepOperation })
              closeDetail()
            })}>{selected.receipt.refund ? 'Удалить чек и возврат' : keepOperation ? 'Удалить чек, оставить расход' : 'Удалить чек и расход'}</Button>)}
          <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>Отмена</Button>
        </div>}
        {!scan && !manage && error && <p role="alert" className="text-destructive">{error}</p>}
      </div>}
    </ResponsiveDialog>
    <ResponsiveDialog open={Boolean(product)} onClose={() => setProduct(undefined)} title={product?.name ?? 'История цен'}>
      {product && <div className="divide-y divide-border">
        {priceError && <p role="alert">{priceError}</p>}
        {online && !priceHistory && !priceError && <ReceiptSkeleton view="prices" />}
        {(priceHistory ?? Object.values(months).flatMap(({ entries }) => rows(entries)))
          .filter((item) => productKey(item.name) === productKey(product.name) &&
            isWeightedItem(item) === isWeightedItem(product))
          .sort((a, b) => b.date.localeCompare(a.date)).map((item, index) => <ItemLine item={item} key={index} />)}
      </div>}
    </ResponsiveDialog>
    {catalog && <CatalogDialog open={manage} onClose={() => setManage(false)} catalog={catalog}
      revision={revision} enabled={canWrite} onWrite={onWrite} />}
  </div>
}

type CatalogDraft = {
  original: Classification
  revision: number
  types: Classification['types']
  moves: Record<string, string>
  deleted: string[]
}

function catalogChanges({ original, types, moves, deleted }: CatalogDraft) {
  const names = new Map(types.map(type => [type.id, type.name.trim()]))
  const changes: string[] = []
  for (const { id, name } of original.types) {
    if (names.has(id)) {
      if (name !== names.get(id)) changes.push('Переименование «' + name + '» → «' + names.get(id) + '»')
    } else {
      const destination = moves[id] === REVIEW ? 'Требует проверки' : names.get(moves[id])
      changes.push((deleted.includes(id) ? 'Удаление' : 'Объединение') + ' «' + name + '» → ' + destination)
    }
  }
  for (const { id, name } of types) {
    if (!original.types.some(type => type.id === id)) changes.push('Новый тип «' + name.trim() + '»')
  }
  return changes
}

function CatalogSummary({ impact, changes }: { impact: CatalogImpact; changes: string[] }) {
  return <div className="grid gap-3 text-sm">
    <ul className="grid gap-1 wrap-anywhere">{changes.map((change, i) => <li key={i}>{change}</li>)}</ul>
    {impact.positions > 0 && <>
      <p className="font-semibold">За всё время · {money(impact.amount)}<br />
        Позиций — {impact.positions}, чеков — {impact.receipts}</p>
      <p>{impact.review > 0
        ? money(impact.review) + ' временно не войдут в «Продукты по чекам». Назначить тип можно в истории чеков.'
        : 'Итог «Продуктов по чекам» сохранится.'} Суммы расходов не изменятся.</p>
      <details className="catalog-months">
        <summary className="cursor-pointer py-3 font-medium">По месяцам</summary>
        <table className="w-full text-right tabular-nums">
          <thead><tr><th className="text-left">Месяц</th><th>Затронуто</th><th>Изменение итога</th></tr></thead>
          <tbody>{Object.entries(impact.months).sort(([a], [b]) => b.localeCompare(a)).map(([month, row]) =>
            <tr key={month}><td className="py-2 text-left">{month.slice(5)}.{month.slice(0, 4)}</td>
              <td>{money(row.amount)}</td><td>{money(-row.review || 0)}</td></tr>)}</tbody>
        </table>
      </details>
    </>}
  </div>
}

function CatalogDialog({ open, onClose, catalog, revision, enabled, onWrite }: {
  open: boolean
  onClose: () => void
  catalog: Classification
  revision: number
  enabled: boolean
  onWrite: (data: Record<string, unknown>) => Promise<Snapshot>
}) {
  const [draft, setDraft] = useState<CatalogDraft>()
  const [selected, setSelected] = useState<string[]>([])
  const [dialog, setDialog] = useState<'merge' | 'delete' | 'discard' | 'summary'>()
  const [target, setTarget] = useState('')
  const [preview, setPreview] = useState<CatalogImpact>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const header = useRef<HTMLButtonElement>(null)
  const [selecting, setSelecting] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const [added, setAdded] = useState<string>()
  const [leaving, setLeaving] = useState<{ index: number; id: string; name: string }[]>([])
  useEffect(() => {
    if (!leaving.length) return
    const timeout = window.setTimeout(() => setLeaving([]), 220)
    return () => window.clearTimeout(timeout)
  }, [leaving])

  const current = draft ?? { original: catalog, revision, types: catalog.types, moves: {}, deleted: [] }
  const types = current.types
  // Keep outgoing labels visible while their space collapses, outside the saved draft.
  const rows = [...types]
  for (const row of leaving) rows.splice(row.index, 0, row)
  const names = types.map(type => productKey(type.name))
  const valid = names.every(Boolean) && names.length === new Set(names).size
  const changes = draft ? catalogChanges(draft) : []
  const stale = draft && draft.revision !== revision
  const chosen = types.filter(type => selected.includes(type.id))
  const existing = chosen.some(type => draft?.original.types.some(old => old.id === type.id) ||
    Object.values(draft?.moves ?? {}).includes(type.id))
  const problem = stale ? 'Данные изменились. Закрой справочник и открой заново, чтобы увидеть актуальные данные.' : error

  function close() {
    setAdded(undefined)
    setLeaving([])
    setDraft(undefined)
    setSelecting(false)
    setSelected([])
    setDialog(undefined)
    setError('')
    onClose()
  }

  function dismiss() {
    setDialog(undefined)
    setError('')
    requestAnimationFrame(() => header.current?.focus())
  }

  function applySelection() {
    if (!draft) return
    const removed = selected.filter(id => id !== target)
    if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      setLeaving(types.flatMap((type, index) => removed.includes(type.id) ? [{ ...type, index }] : []))
    }
    const moves = redirectTypes(draft.moves, removed, target)
    // A type created and removed in this session has no persisted references of its own.
    for (const id of removed) {
      if (!draft.original.types.some(type => type.id === id)) delete moves[id]
    }
    setDraft({ ...draft, moves, types: types.filter(type => !removed.includes(type.id)),
      deleted: dialog === 'delete' ? [...draft.deleted, ...removed] : draft.deleted })
    setSelecting(false)
    setSelected([])
    dismiss()
  }

  async function submit(save: boolean) {
    if (!draft || stale || !enabled || busy || !valid) return
    const next = prepareCatalog(draft.original, types, draft.moves)
    if (!next) return setError('Проверь названия и назначения типов.')
    const body = { action: 'catalog', catalog: next, merges: draft.moves, revision: draft.revision }
    setBusy(true)
    setError('')
    try {
      if (save) {
        await onWrite(body)
        close()
      } else {
        setPreview(await api<CatalogImpact>('/api/receipts?preview=1', 'POST', body))
        setDialog('summary')
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось обновить справочник. Повтори попытку.')
    } finally { setBusy(false) }
  }

  function startAction(action: 'merge' | 'delete') {
    setTarget('')
    setError('')
    setDialog(action)
  }

  const merge = dialog === 'merge'
  const warning = problem && <p role="alert" className="text-sm text-destructive">{problem}</p>
  const locked = busy || !enabled || !!stale
  return <ResponsiveDialog tall open={open} busy={busy} title={selecting ? 'Выбрано' : 'Типы продуктов'}
    onClose={() => changes.length ? setDialog('discard') : close()}
    headerAction={<>
      {selecting && <span key={selected.length} aria-live="polite" className="catalog-count mr-auto text-xl font-bold tabular-nums">{selected.length}</span>}
      <Button ref={header} variant="ghost" className="px-2"
        disabled={!selecting && (locked || !types.length)}
        onClick={() => {
          setAdded(undefined)
          if (!selecting) setDraft(current)
          setSelecting(!selecting)
          setSelected([])
        }}>{selecting ? 'Отмена' : 'Править'}</Button>
    </>}>
    <div className="flex min-h-0 flex-col max-md:flex-1">
      <div className="catalog-add shrink-0" aria-hidden={selecting} inert={selecting}>
        <div>
          <Button className="w-full" variant="outline" disabled={locked || types.length >= 250}
            onClick={() => {
              const id = createId()
              setAdded(id)
              if (list.current) list.current.scrollTop = 0
              setDraft({ ...current, types: [{ id, name: '' }, ...types] })
            }}>Добавить тип</Button>
        </div>
      </div>
      <div ref={list} className="catalog-rows grid min-h-16 content-start gap-1 overflow-y-auto p-1 max-md:flex-1 md:max-h-[55dvh]">
        {!rows.length && <p className="text-muted-foreground">Типов пока нет</p>}
        {rows.map(({ id, name }) => leaving.some(row => row.id === id)
          ? <div key={id} aria-hidden className="catalog-leaving rounded-lg bg-accent">
              <div className="flex min-h-11 items-center px-4 py-2 wrap-anywhere">{name}</div>
            </div>
          : selecting
          ? <label key={id} className={cn('catalog-choice flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-4 py-2 has-focus-visible:outline-2 has-focus-visible:outline-ring',
              selected.includes(id) ? 'bg-accent' : 'bg-input')}>
              <input type="checkbox" className="sr-only accent-primary md:not-sr-only md:size-5 md:shrink-0"
                checked={selected.includes(id)} disabled={locked}
                onChange={event => setSelected(event.target.checked ? [...selected, id] : selected.filter(item => item !== id))} />
              <span className="min-w-0 flex-1 wrap-anywhere">{name.trim() || 'Без названия'}</span>
              <Check aria-hidden className="catalog-check size-5 shrink-0 md:hidden" />
            </label>
          : <Input key={id} data-added={added === id || undefined} value={name} placeholder="Название типа" aria-label={'Название типа ' + (name || 'новый')}
              disabled={locked} maxLength={80}
              aria-invalid={!productKey(name) || names.indexOf(productKey(name)) !== names.lastIndexOf(productKey(name))}
              onChange={event => setDraft({ ...current, types: types.map(type => type.id === id ? { id, name: event.target.value } : type) })} />)}
      </div>
      <div className="mt-3 grid shrink-0 gap-3">
        {!valid && <p className="text-sm text-destructive">Заполни названия без повторов.</p>}
        {!dialog && warning}
        {!selecting && <Button className="catalog-actions" loading={busy && !dialog} disabled={locked || !valid || !changes.length}
          onClick={() => void submit(false)}>Сохранить справочник</Button>}
        {selecting && <div className="catalog-actions flex gap-2">
          <Button className="flex-1" disabled={locked || !valid || selected.length < 2} onClick={() => startAction('merge')}>Объединить</Button>
          <Button className="flex-1" variant="destructive" disabled={locked || !selected.length} onClick={() => startAction('delete')}>Удалить</Button>
        </div>}
      </div>
    </div>
    <AlertDialog open={!!dialog} onOpenChange={next => { if (!next && !busy) dismiss() }}>
      <AlertDialogContent className="wrap-anywhere">
        {dialog === 'discard' ? <>
          <AlertDialogTitle>Сбросить изменения?</AlertDialogTitle>
          <AlertDialogDescription>Все правки с момента открытия справочника будут потеряны.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild><Button variant="outline">Продолжить редактирование</Button></AlertDialogCancel>
            <Button variant="destructive-solid" onClick={close}>Сбросить</Button>
          </AlertDialogFooter>
        </> : dialog === 'summary' && preview ? <>
          <AlertDialogTitle>Сохранить изменения?</AlertDialogTitle>
          <AlertDialogDescription>{Object.keys(draft?.moves ?? {}).length
            ? 'Переносы затронут всю историю и правила распознавания новых покупок.'
            : 'Обновится справочник типов продуктов.'}</AlertDialogDescription>
          <CatalogSummary impact={preview} changes={changes} />
          {warning}
          <AlertDialogFooter>
            <AlertDialogCancel asChild><Button variant="outline" disabled={busy}>Вернуться</Button></AlertDialogCancel>
            <Button loading={busy} disabled={!enabled || !!stale} onClick={() => void submit(true)}>Сохранить</Button>
          </AlertDialogFooter>
        </> : <>
          <AlertDialogTitle>{merge ? 'Какой тип оставить?' : 'Удалить выбранные типы?'}</AlertDialogTitle>
          <AlertDialogDescription>{chosen.map(type => type.name.trim() || 'Без названия').join(', ')}</AlertDialogDescription>
          {merge ? <div className="grid max-h-[35dvh] gap-1 overflow-y-auto p-1">
            {chosen.map(({ id, name }) => <label key={id} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2',
              target === id ? 'bg-accent' : 'bg-input')}>
              <input type="radio" name="merge-target" className="size-5 shrink-0 accent-primary"
                checked={target === id} onChange={() => setTarget(id)} />
              <span className="min-w-0 wrap-anywhere">{name}</span>
            </label>)}
          </div> : existing && <label className="grid gap-2 text-sm">Куда перенести товары?
            <NativeSelect value={target} onChange={event => setTarget(event.target.value)}>
              <option value="" disabled>Выбери назначение</option>
              {types.filter(type => !selected.includes(type.id) && productKey(type.name)).map(type =>
                <option key={type.id} value={type.id}>{type.name}</option>)}
              <option value={REVIEW}>Требует проверки</option>
            </NativeSelect>
          </label>}
          {existing && target && <p className="text-sm">{target === REVIEW
            ? 'Позиции из всех чеков и новые совпадения попадут на проверку. До назначения типа они не войдут в «Продукты по чекам». Расходы сохранятся.'
            : 'Позиции за все месяцы и новые совпадения перейдут в «' + types.find(type => type.id === target)?.name + '». Итоги по продуктам сохранятся.'}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel asChild><Button variant="outline">Назад</Button></AlertDialogCancel>
            <Button disabled={!target && (merge || existing)} variant={merge ? 'default' : 'destructive-solid'}
              onClick={applySelection}>{merge ? 'Объединить' : 'Удалить'}</Button>
          </AlertDialogFooter>
        </>}
      </AlertDialogContent>
    </AlertDialog>
  </ResponsiveDialog>
}
