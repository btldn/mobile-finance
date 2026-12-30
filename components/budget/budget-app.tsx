'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type Touch, type TouchEvent } from 'react'
import { Button as GlassButton } from 'glisse'
import { Illustration } from '@/components/ui/illustration'
import { WifiOff, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { localDate, type Budget, type Operation, type Snapshot } from '@/lib/budget'
import { api, ApiError, cachedSnapshot, createId, readLocal, signoutKey, snapshotKey, writeLocal } from '@/lib/client'
import { Categories } from './categories'
import { takeReceiptLink, type ReceiptLink } from '@/lib/receipt-qr-link'
import { Field, Notice } from './controls'
import { DashboardSkeleton, SidebarSkeleton } from './loading'
import { Dashboard, eventAsOperation } from './dashboard'
import { Food, foodCacheKey } from './food'
import { BottomNav, Sidebar, ScreenHeading, sectionKeys, sections, type ScreenDirection, type Section } from './navigation'
import { OperationForm, Operations } from './operations'
import { Settings, settingsSections, type SettingsSection } from './settings'

const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' })

type Screen = {
  section: Section
  settingsPage?: SettingsSection
  direction?: ScreenDirection
  previousTitle?: string | null
}

export function BudgetApp() {
  const [{ section, settingsPage, direction, previousTitle }, setScreen] = useState<Screen>({ section: 'home' })
  const [today, setToday] = useState('')
  const [selectedMonth, setMonth] = useState('')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [mode, setMode] = useState<'loading' | 'locked' | 'ready' | 'offline'>('loading')
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [receiptOperationId, setReceiptOperationId] = useState<string>()
  const [receiptLink, setReceiptLink] = useState<ReceiptLink>()
  const [error, setError] = useState('')
  const requestVersion = useRef(0)
  const writing = useRef(false)
  const indicator = useRef<HTMLSpanElement>(null)
  const swipeStart = useRef<{ touch: Touch; track?: DOMRect; dragging: boolean } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [scanSlot, setScanSlot] = useState<HTMLDivElement | null>(null)
  const [typesSlot, setTypesSlot] = useState<HTMLDivElement | null>(null)
  const title = settingsPage ? settingsSections[settingsPage].label : sections[section].label

  const clearLocalBudget = useCallback(() => {
    writeLocal(snapshotKey, null)
    writeLocal(foodCacheKey, null)
    setSnapshot(null)
    setOperation(null)
    setReceiptOperationId(undefined)
    setScreen(({ section }) => ({ section }))
    setMode('locked')
  }, [])

  const showSnapshot = useCallback((data: Snapshot) => {
    writeLocal(snapshotKey, JSON.stringify(data))
    setSnapshot(data)
    setMode(navigator.onLine ? 'ready' : 'offline')
  }, [])

  const load = useCallback(async (force = false) => {
    if (writing.current && !force) return
    const version = ++requestVersion.current
    setToday(localDate())
    if (readLocal(signoutKey)) {
      clearLocalBudget()
      return
    }
    try {
      if (!navigator.onLine) throw new Error('Offline')
      const data = await api<Snapshot>('/api/budget')
      if (version !== requestVersion.current || readLocal(signoutKey)) return
      setError('')
      showSnapshot(data)
    } catch (failure) {
      if (version !== requestVersion.current || readLocal(signoutKey)) return
      if (failure instanceof ApiError && failure.status === 401) {
        clearLocalBudget()
        return
      }
      setSnapshot(cachedSnapshot())
      setMode('offline')
    }
  }, [clearLocalBudget, showSnapshot])

  useEffect(() => {
    function receiveReceipt() {
      const link = takeReceiptLink(new URL(window.location.href), path => window.history.replaceState(null, '', path))
      if (!link) return
      setReceiptLink(link)
      setReceiptOperationId(undefined)
      setScreen({ section: 'food' })
    }
    receiveReceipt()
    window.addEventListener('hashchange', receiveReceipt)
    return () => window.removeEventListener('hashchange', receiveReceipt)
  }, [])

  useEffect(() => {
    void load()
    const reconnect = () => { void load() }
    const disconnect = () => {
      if (readLocal(signoutKey)) return
      requestVersion.current += 1
      setMode('offline')
    }
    const followLogout = (event: StorageEvent) => {
      if (event.key !== signoutKey || !event.newValue) return
      setReceiptLink(undefined)
      requestVersion.current += 1
      clearLocalBudget()
    }
    const onForeground = () => { if (document.visibilityState === 'visible') reconnect() }

    window.addEventListener('online', reconnect)
    window.addEventListener('offline', disconnect)
    window.addEventListener('storage', followLogout)
    document.addEventListener('visibilitychange', onForeground)
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
    return () => {
      requestVersion.current += 1
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('storage', followLogout)
      document.removeEventListener('visibilitychange', onForeground)
    }
  }, [clearLocalBudget, load])

  async function refresh() {
    setRefreshing(true)
    try { await load() } finally { setRefreshing(false) }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writing.current) return
    const password = String(new FormData(event.currentTarget).get('password'))
    writing.current = true
    setBusy(true)
    setError('')
    requestVersion.current += 1
    try {
      if (readLocal(signoutKey) === 'pending') await api('/api/session', 'DELETE')
      await api('/api/session', 'POST', { password })
      writeLocal(signoutKey, null)
      await load(true)
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Не удалось подключиться. Проверь интернет и повтори.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function signOut() {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    setError('')
    requestVersion.current += 1
    writeLocal(signoutKey, 'pending')
    setReceiptLink(undefined)
    clearLocalBudget()
    try {
      if (!navigator.onLine) throw new Error('Offline')
      await api('/api/session', 'DELETE')
      writeLocal(signoutKey, 'done')
    } catch {
      setError('Копия на устройстве удалена. Серверный сеанс завершится при следующем входе на этом устройстве.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function save(budget: Budget) {
    await writeBudget('/api/budget', 'PUT', { budget })
  }

  async function writeBudget(path: string, method: string, data: Record<string, unknown>) {
    if (!snapshot || mode !== 'ready' || writing.current) throw new Error('Дождись подключения к серверу.')
    writing.current = true
    setBusy(true)
    requestVersion.current += 1
    try {
      const updated = await api<Snapshot>(path, method, { ...data, revision: snapshot.revision })
      if (!readLocal(signoutKey)) showSnapshot(updated)
      return updated
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) clearLocalBudget()
      if (failure instanceof ApiError && failure.status === 409) await load(true)
      if (!(failure instanceof ApiError) || failure.status >= 500) {
        setMode('offline')
        throw new Error('Связь с сервером прервалась. Обнови данные перед повторной записью.')
      }
      throw failure
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function goTo(next: Section) {
    if (next !== 'food') setReceiptLink(undefined)
    setOperation(null)
    setReceiptOperationId(undefined)
    if (next === section) window.scrollTo({ top: 0 })
    else navigate(next)
  }

  function navigate(next: Section, nextSettingsPage?: SettingsSection) {
    if (next === section && nextSettingsPage === settingsPage) return
    const forward = next === section ? !!nextSettingsPage : sectionKeys.indexOf(next) > sectionKeys.indexOf(section)
    setScreen({
      section: next,
      settingsPage: nextSettingsPage,
      direction: forward ? 'forward' : 'back',
      previousTitle: section === 'home' ? null : title,
    })
    window.scrollTo({ top: 0 })
  }

  function cancelSwipe() {
    swipeStart.current = null
    indicator.current?.removeAttribute('data-dragging')
    indicator.current?.style.removeProperty('--drag-position')
  }

  function startSwipe(event: TouchEvent<HTMLElement>) {
    cancelSwipe()
    const { target, currentTarget, touches } = event
    if (!snapshot || operation || busy || touches.length !== 1 || !(target instanceof Element) ||
      !currentTarget.contains(target) || target.closest('input, select, textarea, [contenteditable]')) return

    const touch = touches[0]
    if (touch.clientX <= 24 || touch.clientX >= window.innerWidth - 24) return
    if (target.closest('nav')) {
      const track = indicator.current?.parentElement?.getBoundingClientRect()
      if (track) swipeStart.current = { touch, track, dragging: false }
      return
    }
    for (let element: Element | null = target; element && element !== currentTarget; element = element.parentElement) {
      if (element.scrollWidth > element.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(element).overflowX)) return
    }
    swipeStart.current = { touch, dragging: false }
  }

  function navPosition(x: number, track: DOMRect) {
    const position = (x - track.left) / track.width * sectionKeys.length - 0.5
    return Math.max(0, Math.min(sectionKeys.length - 1, position))
  }

  function trackSwipe(event: TouchEvent<HTMLElement>) {
    const start = swipeStart.current
    if (!start) return
    const touch = event.touches[0]
    if (event.touches.length !== 1 || touch.identifier !== start.touch.identifier) return cancelSwipe()
    const dx = touch.clientX - start.touch.clientX
    const dy = Math.abs(touch.clientY - start.touch.clientY)
    if (dy >= 16 && dy > Math.abs(dx)) return cancelSwipe()
    if (!start.dragging && (Math.abs(dx) < 8 || Math.abs(dx) < dy * 1.5)) return
    start.dragging = true

    const active = sectionKeys.indexOf(section)
    const offset = Math.max(-1, Math.min(1, -dx / 128))
    const position = start.track ? navPosition(touch.clientX, start.track)
      : settingsPage ? active : Math.max(0, Math.min(sectionKeys.length - 1, active + offset))
    // Keep movement local to the indicator without re-rendering the screen on every touch.
    indicator.current?.style.setProperty('--drag-position', `${position * 100}%`)
    indicator.current?.setAttribute('data-dragging', '')
  }

  function endSwipe(event: TouchEvent<HTMLElement>) {
    const start = swipeStart.current
    cancelSwipe()
    const touch = event.changedTouches[0]
    if (!start || operation || busy || event.touches.length || touch?.identifier !== start.touch.identifier) return

    const dx = touch.clientX - start.touch.clientX
    const dy = touch.clientY - start.touch.clientY
    if (start.track) {
      if (!start.dragging) return
      if (event.cancelable) event.preventDefault()
      const next = sectionKeys[Math.round(navPosition(touch.clientX, start.track))]
      if (next !== section) goTo(next)
      return
    }
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    if (event.cancelable) event.preventDefault()
    if (dx > 0 && settingsPage) {
      navigate('settings')
      return
    }
    const next = sectionKeys[sectionKeys.indexOf(section) + (dx < 0 ? 1 : -1)]
    if (next) goTo(next)
  }

  function edit(entry: Operation) {
    if (snapshot?.receiptOperationIds?.includes(entry.id)) {
      setReceiptOperationId(entry.id)
      setMonth(entry.date.slice(0, 7))
      navigate('food')
      return
    }
    setOperation(entry)
  }

  function add(kind: Operation['kind'] = 'expense') {
    edit({ id: createId(), kind, amount: 0, note: '', date: today })
  }

  const budget = snapshot?.budget
  const planDate = budget?.startDate && budget.startDate > today ? budget.startDate : today
  const month = selectedMonth || planDate.slice(0, 7)
  const editable = mode === 'ready' && !busy
  const editingOperation = !!operation && !!budget?.operations.some(({ id }) => id === operation.id)
  const hasDashboard = budget && today && month
  return <div className={mode === 'loading' || hasDashboard ? 'app-shell' : undefined}>
    {mode === 'loading' ? <SidebarSkeleton count={sectionKeys.length} /> :
      hasDashboard && <Sidebar active={section} onChange={goTo} />}
    <main className={`app-main app-width px-4 sm:px-6 ${section === 'home' ? 'app-home' : ''}`}
      onTouchStart={startSwipe} onTouchMove={trackSwipe} onTouchEnd={endSwipe} onTouchCancel={cancelSwipe}>
      {mode === 'loading' ? <DashboardSkeleton /> : !budget || !today || !month ? <div className="loaded mx-auto mt-6 grid max-w-sm gap-4 sm:mt-20">
        {mode === 'offline' ? <Card>
          <CardHeader><WifiOff className="mb-2 size-8 text-muted-foreground" aria-hidden /><CardTitle>Бюджет недоступен</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">Подключись к интернету, чтобы открыть бюджет на этом устройстве.</p>
            <Button loading={refreshing} onClick={refresh}>{!refreshing && <RefreshCw />} Повторить</Button>
          </CardContent>
        </Card> : <Card>
          <CardHeader>
            <Illustration name="purse" className="mx-auto size-28" />
            <CardTitle className="text-center text-2xl">Вход в бюджет</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4" onSubmit={signIn}>
              <Field label="Пароль"><Input type="password" name="password" autoComplete="current-password" required maxLength={200} disabled={busy} /></Field>
              {error && <Notice error>{error}</Notice>}
              <Button type="submit" loading={busy}>{busy ? 'Подождите…' : 'Войти'}</Button>
            </form>
          </CardContent>
        </Card>}
      </div> : <>
        {section === 'home' ? <h1 className="sr-only">{title}</h1> :
          <ScreenHeading title={title} previousTitle={previousTitle} headingRef={heading} busy={busy}
            onBack={settingsPage ? () => navigate('settings') : undefined}
            leadingAction={section === 'food' && <div ref={setScanSlot} />}
            action={section === 'food' ? <div ref={setTypesSlot} /> : section === 'operations' && <GlassButton type="button" className="glass-add"
              icon={<Plus aria-hidden />} aria-label="Добавить операцию" onClick={() => add()} disabled={!editable} />} />}
        {mode === 'offline' && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-3xl bg-card p-3">
          <WifiOff aria-hidden className="ml-1 size-5" />
          <Notice>Только просмотр · Данные от {dateTime.format(new Date(snapshot.updatedAt))}</Notice>
          <Button variant="outline" loading={refreshing} onClick={refresh}>{!refreshing && <RefreshCw />} Обновить</Button>
        </div>}
        {section === 'settings' ?
          <Settings receiptOperationIds={snapshot.receiptOperationIds} section={settingsPage ?? null} direction={direction} heading={heading}
            onOpen={(page) => navigate('settings', page)}
            budget={budget} revision={snapshot.revision} today={today} editable={editable} busy={busy}
            onSave={save} onRestore={async (data) => {
              await writeBudget('/api/receipts?restore=1', 'POST', data)
              writeLocal(foodCacheKey, null)
            }} onLogout={() => { void signOut() }} /> :
          <div key={section} className={direction ? undefined : 'loaded'} data-screen-direction={direction}>
            {section === 'home' && <Dashboard receiptOperationIds={snapshot.receiptOperationIds} onOpenReceipt={edit} budget={budget} today={planDate} month={month} setMonth={setMonth} onSave={save}
              onAll={() => goTo('operations')} editable={editable} onAdd={add} onEvent={(event) => edit(eventAsOperation(event, today))} />}
            {section === 'operations' && <Operations today={today} onAdd={add} budget={budget} month={month} setMonth={setMonth}
              editable={editable} onEdit={edit} receiptOperationIds={snapshot.receiptOperationIds} />}
            {section === 'food' && <Food budget={budget} revision={snapshot.revision} month={month} setMonth={setMonth}
              scanSlot={scanSlot} typesSlot={typesSlot}
              receiptLink={receiptLink} onLinkHandled={() => setReceiptLink(undefined)}
              online={mode === 'ready'} editable={editable} onWrite={(data) => writeBudget('/api/receipts', 'POST', data)}
              openOperationId={receiptOperationId} onClearOperation={() => setReceiptOperationId(undefined)} />}
            {section === 'budget' && <Categories budget={budget} month={month} setMonth={setMonth} today={today} planDate={planDate}
              editable={editable} busy={busy} onSave={save} />}
          </div>}
        <BottomNav indicatorRef={indicator} active={section} onChange={goTo} />
        <ResponsiveDialog open={!!operation} onClose={() => setOperation(null)} busy={busy}
          title={editingOperation ? 'Редактирование операции' : 'Новая операция'}>
          {operation && <OperationForm key={operation.id} budget={budget} operation={operation} exists={editingOperation} editable={editable} busy={busy}
          today={today} onCancel={() => setOperation(null)}
          onSave={async (entry) => {
            const operations = budget.operations.some(({ id }) => id === entry.id)
              ? budget.operations.map((item) => item.id === entry.id ? entry : item) : [...budget.operations, entry]
            await save({ ...budget, operations })
            setMonth(section === 'home' && entry.event ? entry.event.month : entry.date.slice(0, 7))
            setOperation(null)
          }}
          onRemove={async (entry) => {
            await save({ ...budget, operations: budget.operations.filter(({ id }) => id !== entry.id) })
            setOperation(null)
          }} />}
        </ResponsiveDialog>
      </>}
    </main>
  </div>
}
