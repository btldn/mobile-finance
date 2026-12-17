'use client'

import { useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function ReceiptScanner({ onRead, busy }: { onRead: (value: string) => void; busy: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState(false)
  const [qr, setQr] = useState('')
  const [error, setError] = useState('')
  const [decoding, setDecoding] = useState(false)

  useEffect(() => {
    if (!camera || !video.current) return
    let cancelled = false
    let stream: MediaStream | undefined
    let controls: IScannerControls | undefined
    const target = video.current
    async function start() {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser')
        if (cancelled) return
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return }
        controls = await new BrowserQRCodeReader().decodeFromStream(stream, target, (result, _error, scan) => {
          if (!result || cancelled) return
          cancelled = true
          scan.stop()
          setQr(result.getText())
          setCamera(false)
        })
        if (cancelled) controls.stop()
      } catch {
        if (!cancelled) {
          setError('Не удалось открыть камеру. Проверь разрешение или выбери фото.')
          setCamera(false)
        }
      }
    }
    void start()
    return () => {
      cancelled = true
      controls?.stop()
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [camera])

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
      setCamera(!camera)
    }}>{camera ? 'Выключить камеру' : 'Открыть камеру'}</Button>
    {camera && <video ref={video} className="max-h-64 w-full rounded-xl bg-muted" muted playsInline />}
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

