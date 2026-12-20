'use client'

import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { ReceiptLink } from '@/lib/receipt-qr-link'
import { ScanLine } from 'lucide-react'
import { ReceiptSkeleton } from './loading'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { money, shiftMonth, type Budget, type Snapshot } from '@/lib/budget'
import { api, createId, readLocal, signoutKey, writeLocal } from '@/lib/client'
import {
  classify, defaultTypes, groupItems, isWeightedItem, NONFOOD, productKey, REVIEW,
  type Classification, type Receipt, type ReceiptMonth, type SavedReceipt,
} from '@/lib/receipts'
import { MonthPicker } from './navigation'
import { CategoryIcon, Disclosure } from './presentation'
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

export function Food({ budget, revision, month, setMonth, online, editable, onWrite, openOperationId, onClearOperation, receiptLink, onLinkHandled }: {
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

  const monthData = months[month]
  const catalog = monthData?.catalog
  const sortedTypes = useMemo(() => [...(catalog?.types ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ru')), [catalog?.types])
  const entries = monthData?.entries ?? []
  const selected = entries.find((entry) => entry.receipt.id === detail || entry.operationId === openOperationId)
  const canWrite = Boolean(editable && catalog && !busy && monthData?.revision === revision)
  const itemRows = rows(entries)
  const foodTotal = totalFood(monthData) ?? 0
  const priorData = months[previousMonth]
  const previousTotal = (!online || priorData?.revision === monthData?.revision) ? totalFood(priorData) : undefined
  const totals = new Map<string, number>()
  for (const { type, sum } of itemRows) {
    if (type !== NONFOOD && type !== REVIEW) totals.set(type, (totals.get(type) ?? 0) + sum)
  }
  const pendingTotal = itemRows.filter(({ type }) => type === REVIEW).reduce((sum, item) => sum + item.sum, 0)
  const linked = new Set(monthData?.linkedOperationIds)
  const manual = budget.operations.filter((op) =>
    op.kind === 'expense' && op.date.startsWith(month) && op.categoryId === 'food' && !linked.has(op.id),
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
    <MonthPicker month={month} onChange={(next) => { closeDetail(); setMonth(next) }} />
    <div className="flex flex-wrap gap-2">
      <Button variant={view === 'summary' ? 'default' : 'outline'} aria-pressed={view === 'summary'} onClick={() => setView('summary')}>По типам</Button>
      <Button variant={view === 'history' ? 'default' : 'outline'} aria-pressed={view === 'history'} onClick={() => setView('history')}>История чеков</Button>
      <Button variant="outline" disabled={!canWrite} onClick={beginScan}><ScanLine /> Сканировать чек</Button>
      <Button variant="outline" disabled={!canWrite} onClick={() => { setError(''); setManage(true) }}>Типы продуктов</Button>
    </div>
    {loadError && <p role="alert" className="text-destructive">{loadError} <Button variant="outline" onClick={() => { setLoadError(''); setRetry((value) => value + 1) }}>Повторить</Button></p>}
    {receiptLink?.qr === null && <p role="alert" className="text-destructive">
      В ссылке нет корректного QR-кода чека. Отсканируй чек ещё раз.
      <Button variant="outline" onClick={onLinkHandled}>Закрыть</Button>
    </p>}
    {receiptLink?.qr && !online && <p role="status">Чек загрузится при подключении к интернету. Оставь раздел открытым.</p>}
    {!monthData && !loadError && (online ? <ReceiptSkeleton view={view} /> : <p role="status">За этот месяц нет сохранённой офлайн-копии.</p>)}
    {catalog && view === 'summary' && <>
      <Card className="loaded gap-1 p-4">
        <h2 className="font-semibold">Продукты по чекам</h2>
        <p className="text-3xl font-bold tabular-nums">{money(foodTotal)}</p>
        {previousTotal !== undefined && <p className="text-muted-foreground">К прошлому месяцу {foodTotal > previousTotal ? '+' : ''}{money(foodTotal - previousTotal)}</p>}
        {manual > 0 && <p>Без детализации · {money(manual)}</p>}
        {pendingTotal > 0 && <p>Требует проверки · {money(pendingTotal)}</p>}
      </Card>
      {totals.size === 0 && <p className="text-muted-foreground">В этом месяце пока нет продуктов с назначенным типом.</p>}
      {[...totals].sort((a, b) => b[1] - a[1] || nameOf(a[0], catalog).localeCompare(nameOf(b[0], catalog), 'ru')).map(([type, sum]) =>
        <Card key={type} className="loaded px-4 py-2">
          <Disclosure animated title={<span className="flex min-w-0 flex-1 items-center gap-3 py-1">
            <CategoryIcon id={type} variant="food" />
            <span className="grid min-w-0 gap-0.5">
              <span className="wrap-anywhere">{nameOf(type, catalog)}</span>
              <span className="wrap-anywhere text-sm font-medium tabular-nums">
                {money(sum)} <span className="text-muted-foreground">· {percent.format(foodTotal ? sum / foodTotal : 0)}</span>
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
            <span className="shrink-0 tabular-nums">{money(receipt.total)}</span>
          </Button>
        </Card>)}
      {!entries.length && <p className="text-muted-foreground">За этот месяц нет чеков.</p>}
      {openOperationId && loaded === month && !selected && <p role="status">Для этой операции чек не найден.</p>}
    </>}
    <ResponsiveDialog open={scan} onClose={() => { setScan(false); setError('') }} busy={busy}
      title={preview ? 'Проверь чек' : 'Сканировать чек'}>
      {preview && catalog ? <div className="grid grid-cols-1 gap-3 wrap-anywhere">
        <p>{preview.receipt.store} · <ReceiptDate date={preview.receipt.date} /> · <strong>{money(preview.receipt.total)}</strong></p>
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
        })}>{operationId === '' ? 'Сохранить чек и создать расход' : 'Привязать чек к расходу'}</Button>
        <Button variant="outline" disabled={busy} onClick={() => { setPreview(undefined); setError('') }}>Другой QR-код</Button>
      </div> : scan && <ReceiptScanner onRead={(value) => void lookup(value)} busy={busy} />}
      {scan && error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
    </ResponsiveDialog>
    <ResponsiveDialog open={Boolean(selected && catalog)} onClose={closeDetail} busy={busy} title={selected?.receipt.store ?? 'Чек'}>
      {selected && catalog && <div className="grid grid-cols-1 gap-3 wrap-anywhere">
        <p><ReceiptDate date={selected.receipt.date} /> · {selected.receipt.time} · <strong>{money(selected.receipt.total)}</strong></p>
        <p className="text-sm text-muted-foreground">
          Продукты · {money(totalFood({ entries: [selected], catalog, linkedOperationIds: [], revision }) ?? 0)}
          {' · Не еда · '}{money(selected.receipt.items.reduce((sum, item, i) => selected.types[i] === NONFOOD ? sum + item.sum : sum, 0))}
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
          <p>Что сделать со связанным расходом?</p>
          {[true, false].map((keepOperation) => <Button key={String(keepOperation)} variant={keepOperation ? 'outline' : 'destructive-solid'}
            disabled={!canWrite} onClick={() => void run(async () => {
              await onWrite({ action: 'delete', id: selected.receipt.id, keepOperation })
              closeDetail()
            })}>{keepOperation ? 'Удалить чек, оставить расход' : 'Удалить чек и расход'}</Button>)}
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
    <ResponsiveDialog open={manage && Boolean(catalog)} onClose={() => { setManage(false); setError('') }} busy={busy} title="Типы продуктов">
      {manage && catalog && <CatalogForm catalog={catalog} busy={!canWrite} onSave={(next, merges) => void run(async () => {
        await onWrite({ action: 'catalog', catalog: next, merges })
        setManage(false)
      })} />}
      {manage && error && <p role="alert" className="text-destructive">{error}</p>}
    </ResponsiveDialog>
  </div>
}

function CatalogForm({ catalog, busy, onSave }: {
  catalog: Classification; busy: boolean; onSave: (value: Classification, merges: Record<string, string>) => void
}) {
  const [types, setTypes] = useState(catalog.types)
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [merges, setMerges] = useState<Record<string, string>>({})
  const names = types.map(({ name }) => productKey(name))
  const valid = names.every(Boolean) && new Set(names).size === names.length

  function merge() {
    setTypes((current) => current.filter(({ id }) => id !== source))
    setMerges((current) => ({
      ...Object.fromEntries(Object.entries(current).map(([id, value]) => [id, value === source ? target : value])),
      [source]: target,
    }))
    setSource('')
    setTarget('')
  }

  return <form className="grid gap-3" onSubmit={(event) => {
    event.preventDefault()
    const remap = (id: string) => merges[id] ?? id
    const aliases = Object.fromEntries(defaultTypes.map(({ id, name }) => [name, remap(catalog.aliases[name] ?? id)]))
    const overrides = Object.fromEntries(Object.entries(catalog.overrides).map(([key, id]) => [key, remap(id)]))
    onSave({ types, aliases, overrides }, merges)
  }}>
    <Button type="button" variant="outline" disabled={busy || types.length >= 250}
      onClick={() => setTypes([...types, { id: createId(), name: '' }])}>Добавить тип</Button>
    <div className="grid max-h-52 gap-1 overflow-y-auto p-1">
      {types.map(({ id, name }) => <Input key={id} value={name} placeholder="Название типа" aria-label={'Название типа ' + (name || 'новый')}
        disabled={busy} required maxLength={80}
        onChange={(event) => setTypes(types.map((type) => type.id === id ? { id, name: event.target.value } : type))} />)}
    </div>
    <label className="grid gap-1">Тип для объединения
      <NativeSelect value={source} onChange={(event) => setSource(event.target.value)} disabled={busy}>
        <option value="">Выбери тип</option>{types.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </NativeSelect>
    </label>
    <label className="grid gap-1">Перенести товары в
      <NativeSelect value={target} onChange={(event) => setTarget(event.target.value)} disabled={busy}>
        <option value="">Выбери тип</option>{types.filter(({ id }) => id !== source).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </NativeSelect>
    </label>
    <Button type="button" variant="outline" disabled={busy || !source || !target || source === target} onClick={merge}>Объединить типы</Button>
    <Button type="submit" disabled={busy || !valid}>Сохранить справочник</Button>
  </form>
}

