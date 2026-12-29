'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { parseReceiptQr } from '@/lib/receipts'
import type { ScanRequest } from '@/lib/receipt-qr'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'

type CameraOptions = {
  zoom?: number
  torch?: boolean
  focusMode?: string
  pointsOfInterest?: { x: number; y: number }[]
}

type CameraCapabilities = {
  zoom?: { min: number; max: number; step?: number }
  torch?: boolean
  focusMode?: string[]
}

// One pending frame per session. A slow decoder never builds a video queue.
function createDecoder() {
  let worker: Worker | undefined
  let pending: ((text: string | null) => void) | undefined
  let fallback = false
  let stopped = false
  function close() {
    worker?.terminate()
    worker = undefined
    pending?.(null)
  }
  function startWorker() {
    return worker ??= new Worker(new URL('../../lib/receipt-qr.worker.ts', import.meta.url))
  }
  return {
    warm() {
      try {
        startWorker().onerror = () => { fallback = true; close() }
      } catch {
        fallback = true
      }
    },
    stop() {
      stopped = true
      close()
    },
    async read(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, recover = true) {
      if (!fallback) {
        try {
          const decoder = startWorker()
          const frame = context.getImageData(0, 0, canvas.width, canvas.height)
          const result = await new Promise<string | null>((resolve) => {
            const timeout = window.setTimeout(close, 8000)
            pending = text => {
              window.clearTimeout(timeout)
              pending = undefined
              resolve(text)
            }
            decoder.onmessage = event => pending?.(event.data)
            decoder.onerror = decoder.onmessageerror = close
            decoder.postMessage({ frame, recover } satisfies ScanRequest, [frame.data.buffer])
          })
          if (result !== null) return result
        } catch {
          // Use the previous reader when workers or WebAssembly are unavailable.
        }
        close()
        if (stopped) return ''
        fallback = true
      }
      const { BrowserQRCodeReader } = await import('@zxing/browser')
      if (stopped) return ''
      try {
        return new BrowserQRCodeReader().decodeFromCanvas(canvas).getText().trim()
      } catch (error) {
        const kind = (error as { getKind?: () => string }).getKind?.()
        if (kind && ['NotFoundException', 'ChecksumException', 'FormatException'].includes(kind)) return ''
        throw error
      }
    },
  }
}

export function ReceiptScanner({ onRead, busy }: { onRead: (value: string) => void; busy: boolean }) {
  const photo = useRef<ReturnType<typeof createDecoder> | null>(null)
  useEffect(() => () => { photo.current?.stop(); photo.current = null }, [])
  const video = useRef<HTMLVideoElement>(null)

  const [camera, setCamera] = useState(false)
  const [deviceId, setDeviceId] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [active, setActive] = useState<{ track: MediaStreamTrack; caps: CameraCapabilities }>()
  const [settings, setSettings] = useState<CameraOptions>({})
  const [adjusting, setAdjusting] = useState(false)
  const zoom = active?.caps.zoom
  const levels = zoom ? [1, 2, 3].filter(level => level >= zoom.min && level <= zoom.max &&
    (!zoom.step || Math.abs((level - zoom.min) / zoom.step - Math.round((level - zoom.min) / zoom.step)) < 0.001)) : []
  const canFocus = active?.caps.focusMode?.includes('continuous') &&
    'pointsOfInterest' in (navigator.mediaDevices?.getSupportedConstraints?.() ?? {})

  async function adjust(options: CameraOptions) {
    if (!active || adjusting) return
    const { track } = active
    setAdjusting(true)
    setError('')
    try {
      const { zoom, torch } = track.getSettings() as CameraOptions
      const changes = { ...(active.caps.zoom && { zoom }), ...(active.caps.torch && { torch }), ...options }
      await track.applyConstraints({ advanced: [changes as MediaTrackConstraintSet] })
      if (track.readyState !== 'live') return
      const actual = track.getSettings() as CameraOptions
      setSettings(actual)
      if ((options.zoom !== undefined && actual.zoom !== options.zoom) ||
          (options.torch !== undefined && actual.torch !== options.torch)) {
        setError('Камера не применила настройку.')
      }
    } catch {
      if (track.readyState === 'live') setError('Не удалось изменить настройку камеры.')
    } finally {
      if (track.readyState === 'live') setAdjusting(false)
    }
  }
  const [qr, setQr] = useState('')
  const [error, setError] = useState('')
  const [decoding, setDecoding] = useState(false)
  const [status, setStatus] = useState('')
  const [locked, setLocked] = useState(false)
  const submitScan = useEffectEvent((value: string) => {
    if (!busy) onRead(value)
  })

  useEffect(() => {
    if (!camera || !video.current) return
    let cancelled = false
    let stream: MediaStream | undefined
    let timer: number | undefined
    const target = video.current
    const canvas = document.createElement('canvas')
    const quick = document.createElement('canvas')
    let decoder: ReturnType<typeof createDecoder> | undefined
    function stop() {
      cancelled = true
      decoder?.stop()
      canvas.width = 0
      quick.width = 0
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      target.srcObject = null
    }
    function fail(message: string) {
      if (cancelled) return
      stop()
      setCamera(false)
      setError(message)
    }
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
            width: { ideal: 3840 }, height: { ideal: 2160 },
          },
          audio: false,
        })
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return }
        const [track] = stream.getVideoTracks()
        track.onended = () => fail('Камера отключилась. Открой её снова.')
        const capabilities = (track.getCapabilities?.() ?? {}) as CameraCapabilities
        if (capabilities.focusMode?.includes('continuous')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
        }
        if (cancelled) return
        target.srcObject = stream
        await target.play()
        if (cancelled) return
        setActive({ track, caps: capabilities })
        setSettings(track.getSettings())
        setAdjusting(false)
        void navigator.mediaDevices.enumerateDevices?.().then(list => {
          if (!cancelled) setDevices(list.filter(d => d.kind === 'videoinput' && d.deviceId))
        }).catch(() => {})
        decoder = createDecoder()
        decoder.warm()
        const { receiptCorners, createCaptureGate, createScanPlan, receiptRegion } = await import('@/lib/receipt-qr')
        if (cancelled) return
        const preview = document.createElement('canvas')
        const size = 400
        preview.width = preview.height = size
        const small = preview.getContext('2d', { willReadFrequently: true })
        const context = canvas.getContext('2d', { willReadFrequently: true })
        const fast = quick.getContext('2d', { willReadFrequently: true })
        if (!context || !small || !fast) return fail('Не удалось обработать видео. Попробуй выбрать фото.')
        const started = performance.now()
        const plan = createScanPlan()
        const reader = decoder
        const gate = createCaptureGate(size, () => {
          const { videoWidth: width, videoHeight: height } = target
          const side = Math.min(width, height)
          if (canvas.width !== side || canvas.height !== side) canvas.width = canvas.height = side
          context.drawImage(target, (width - side) / 2, (height - side) / 2, side, side, 0, 0, side, side)
        })
        const guide = 'Помести QR-код в рамку. Чек загрузится автоматически.'
        let lastTime = -1
        const scan = async () => {
          if (cancelled) return
          const { videoWidth: width, videoHeight: height } = target
          if (target.readyState >= 2 && width && height && target.currentTime !== lastTime) {
            lastTime = target.currentTime
            const side = Math.min(width, height)
            const left = (width - side) / 2, top = (height - side) / 2
            let value = ''
            let delay = 110
            try {
              small.drawImage(target, left, top, side, side, 0, 0, size, size)
              const frame = small.getImageData(0, 0, size, size)
              small.clearRect(0, 0, size, size)
              const now = performance.now()
              const corners = receiptCorners(frame)
              const phase = gate(frame, corners, now)
              frame.data.fill(0)
              const step = plan(corners, now - started)
              delay = step.delay
              if (phase === 'search' && canvas.width) canvas.width = 0
              setLocked(!!step.region)
              if (phase === 'capture') {
                // Use the sharpest full-resolution still for difficult prints.
                value = await reader.read(canvas, context)
                canvas.width = 0
              } else if (step.wide || step.region) {
                const area = step.wide || !step.region
                  ? { x: 0, y: 0, width: side, height: side }
                  : receiptRegion(step.region, size, side)
                const scale = Math.min(1, 800 / Math.max(area.width, area.height))
                quick.width = Math.max(1, Math.round(area.width * scale))
                quick.height = Math.max(1, Math.round(area.height * scale))
                fast.drawImage(target, left + area.x, top + area.y, area.width, area.height,
                  0, 0, quick.width, quick.height)
                value = await reader.read(quick, fast, false)
              }
              if (cancelled) return
              if (!value) {
                setStatus(step.region ? 'Не двигай камеру…' : now - started > 5000
                  ? 'Помести весь код в кадр. Измени расстояние или убери блики.' : guide)
              }
            } catch {
              return fail('Не удалось прочитать видео. Открой камеру снова.')
            } finally {
              if (quick.width) quick.width = 0
            }
            if (value && parseReceiptQr(value)) {
              stop()
              setQr(value)
              setCamera(false)
              submitScan(value)
              return
            }
            if (value) setStatus('Это не QR-код чека. Наведи камеру на код с чека.')
            timer = window.setTimeout(scan, delay)
            return
          }
          timer = window.setTimeout(scan, 150)
        }
        setStatus(guide)
        scan()
      } catch {
        fail('Не удалось открыть камеру. Проверь разрешение или выбери фото.')
      }
    }
    void start()
    return stop
  }, [camera, deviceId])

  async function decode(file: File) {
    setCamera(false)
    setDecoding(true)
    setError('')
    const url = URL.createObjectURL(file)
    const decoder = createDecoder()
    photo.current = decoder
    setQr('')
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      if (photo.current !== decoder) return
      const scale = Math.min(1, 2560 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.naturalWidth * scale)
      canvas.height = Math.round(image.naturalHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error()
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const value = await decoder.read(canvas, context).finally(() => { canvas.width = 0 })
      if (photo.current !== decoder) return
      if (!value) throw new Error()
      if (!parseReceiptQr(value)) setError('Это не QR-код чека.')
      else setQr(value)
    } catch {
      setError('QR-код не прочитан. Попробуй более чёткое фото или вставь строку QR.')
    } finally {
      decoder.stop()
      photo.current = null
      URL.revokeObjectURL(url)
      setDecoding(false)
    }
  }

  return <form className="grid gap-3" onSubmit={(event) => {
    event.preventDefault()
    setCamera(false)
    onRead(qr)
  }}>
    <Button variant="outline" type="button" disabled={busy || decoding} onClick={() => {
      if (!camera && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) {
        setError('Для камеры нужно открыть приложение по HTTPS. Можно выбрать фото.')
        return
      }
      setError('')
      setStatus('Открываем камеру…')
      setLocked(false)
      setDeviceId('')
      setActive(undefined)
      setDevices([])
      setCamera(!camera)
    }}>{camera ? 'Выключить камеру' : 'Открыть камеру'}</Button>
    {camera && <>
      <div className="relative mx-auto aspect-square w-full max-w-72 overflow-hidden rounded-xl bg-muted">
        <video ref={video} className="size-full object-cover" muted playsInline autoPlay />

        {canFocus && <button type="button" aria-label="Сфокусировать камеру" disabled={adjusting}
          className="absolute inset-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={event => {
            const target = video.current
            if (!target?.videoWidth || !target.videoHeight) return
            const rect = event.currentTarget.getBoundingClientRect()
            const side = Math.min(target.videoWidth, target.videoHeight)
            const x = event.detail ? (event.clientX - rect.left) / rect.width : 0.5
            const y = event.detail ? (event.clientY - rect.top) / rect.height : 0.5
            void adjust({ focusMode: 'continuous', pointsOfInterest: [{
              x: 0.5 + (x - 0.5) * side / target.videoWidth,
              y: 0.5 + (y - 0.5) * side / target.videoHeight,
            }] })
          }} />}
        <div aria-hidden className={`pointer-events-none absolute inset-[14%] rounded-xl ring-1 ring-foreground ${locked ? 'border-4 border-primary' : 'border-2 border-background'}`} />
      </div>
      {active && devices.length > 1 && <NativeSelect aria-label="Камера" value={active.track.getSettings().deviceId ?? deviceId}
        onChange={event => {
          setDeviceId(event.target.value)
          setActive(undefined)
          setError('')
          setStatus('Переключаем камеру…')
          setLocked(false)
        }}>
        {devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label || 'Камера ' + (index + 1)}
        </option>)}
      </NativeSelect>}
      {(levels.length > 1 || active?.caps.torch) && <div className="flex flex-wrap justify-center gap-2">
        {levels.length > 1 && levels.map(level => <Button key={level} disabled={adjusting}
          variant={settings.zoom === level ? 'default' : 'outline'} aria-pressed={settings.zoom === level}
          onClick={() => void adjust({ zoom: level })}>×{level}</Button>)}
        {active?.caps.torch && <Button disabled={adjusting} variant={settings.torch ? 'default' : 'outline'}
          aria-pressed={!!settings.torch} onClick={() => void adjust({ torch: !settings.torch })}>Фонарик</Button>}
      </div>}
      {canFocus && <p className="text-center text-sm">Коснись кода для фокусировки.</p>}
      <p role="status" className="text-center text-sm text-muted-foreground">{status}</p>
    </>}
    <label className="grid gap-1 text-sm font-medium">Фото или скриншот QR
      <Input type="file" accept="image/*" disabled={busy || decoding} onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void decode(file)
      }} />
    </label>
    <label className="grid gap-1 text-sm font-medium">Строка QR-кода
      <Input disabled={decoding} value={qr} onChange={(event) => setQr(event.target.value)} maxLength={512} autoComplete="off" />
    </label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" loading={busy || decoding} disabled={!qr.trim()}>{busy ? 'Получаем чек…' : decoding ? 'Читаем QR…' : 'Получить чек'}</Button>
  </form>
}

