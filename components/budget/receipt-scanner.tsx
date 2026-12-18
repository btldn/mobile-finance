'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { parseReceiptQr } from '@/lib/receipts'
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

export function ReceiptScanner({ onRead, busy }: { onRead: (value: string) => void; busy: boolean }) {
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
  const submitScan = useEffectEvent((value: string) => {
    if (!busy) onRead(value)
  })

  useEffect(() => {
    if (!camera || !video.current) return
    let cancelled = false
    let stream: MediaStream | undefined
    let timer: number | undefined
    const target = video.current
    function stop() {
      cancelled = true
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
        const { BrowserQRCodeReader } = await import('@zxing/browser')
        if (cancelled) return
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
            width: { ideal: 1920 }, height: { ideal: 1080 },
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
        const reader = new BrowserQRCodeReader()
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return fail('Не удалось обработать видео. Попробуй выбрать фото.')
        const started = Date.now()
        let frame = 0
        const scan = () => {
          if (cancelled) return
          const { videoWidth: width, videoHeight: height } = target
          if (target.readyState >= 2 && width && height) {
            // Alternate the visible square and a tighter crop for small receipt codes.
            const side = Math.min(width, height) * (frame++ % 2 ? 0.65 : 1)
            const size = Math.min(800, Math.round(side))
            if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size
            let value = ''
            try {
              context.drawImage(target, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size)
              value = reader.decodeFromCanvas(canvas).getText().trim()
            } catch (error) {
              const kind = (error as { getKind?: () => string })?.getKind?.()
              if (!kind || !['NotFoundException', 'ChecksumException', 'FormatException'].includes(kind)) {
                return fail('Не удалось прочитать видео. Открой камеру снова.')
              }
            }
            if (value && parseReceiptQr(value)) {
              stop()
              setQr(value)
              setCamera(false)
              submitScan(value)
              return
            }
            if (value) setStatus('Это не QR-код чека. Наведи камеру на код с чека.')
            else if (Date.now() - started > 5000) setStatus('Код пока не читается. Измени расстояние или убери блики.')
          }
          timer = window.setTimeout(scan, 150)
        }
        setStatus('Помести QR-код в рамку. Чек загрузится автоматически.')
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
    try {
      const { BrowserQRCodeReader } = await import('@zxing/browser')
      const result = await new BrowserQRCodeReader().decodeFromImageUrl(url)
      setQr(result.getText())
    } catch {
      setError('QR-код не прочитан. Попробуй более чёткое фото или вставь строку QR.')
    } finally {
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
        <div aria-hidden className="pointer-events-none absolute inset-[14%] rounded-xl border-2 border-background ring-1 ring-foreground" />
      </div>
      {active && devices.length > 1 && <NativeSelect aria-label="Камера" value={active.track.getSettings().deviceId ?? deviceId}
        onChange={event => {
          setDeviceId(event.target.value)
          setActive(undefined)
          setError('')
          setStatus('Переключаем камеру…')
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
        if (file) void decode(file)
      }} />
    </label>
    <label className="grid gap-1 text-sm font-medium">Строка QR-кода
      <Input value={qr} onChange={(event) => setQr(event.target.value)} maxLength={512} autoComplete="off" />
    </label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" disabled={busy || decoding || !qr.trim()}>{busy ? 'Получаем чек…' : decoding ? 'Читаем QR…' : 'Получить чек'}</Button>
  </form>
}

