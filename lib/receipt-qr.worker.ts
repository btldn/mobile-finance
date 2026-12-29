import { prepareZXingModule } from 'zxing-wasm/reader'
import { scanReceipt, type ScanRequest } from './receipt-qr.ts'

const wasm = new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)
const ready = prepareZXingModule({
  overrides: { locateFile: () => wasm.href }, fireImmediately: true,
}).then(() => true, () => false)

self.onmessage = async ({ data }: MessageEvent<ScanRequest>) => {
  let value: string | null = null
  try {
    if (await ready) value = await scanReceipt(data)
  } catch {
    // A null response requests the browser fallback.
  } finally {
    data.frame.data.fill(0)
  }
  self.postMessage(value)
}
