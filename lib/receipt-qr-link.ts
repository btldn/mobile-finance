import { parseReceiptQr } from './receipts.ts'

export type ReceiptLink = { qr: string | null }

export function takeReceiptLink(url: URL, replace: (path: string) => void): ReceiptLink | undefined {
  const prefix = '#receipt='
  if (!url.hash.startsWith(prefix)) return
  const value = url.hash.slice(prefix.length)
  replace(url.pathname + url.search)
  if (value.length > 512 * 3) return { qr: null }
  try {
    const qr = decodeURIComponent(value).trim()
    return { qr: qr.length <= 512 && parseReceiptQr(qr) ? qr : null }
  } catch {
    return { qr: null }
  }
}
