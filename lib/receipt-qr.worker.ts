import { prepareZXingModule } from 'zxing-wasm/reader'
import { scanReceipt, type ScanRequest } from './receipt-qr.ts'

const wasm = new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)
prepareZXingModule({ overrides: { locateFile: () => wasm.href } })

self.onmessage = async ({ data }: MessageEvent<ScanRequest>) => {
  try {
    self.postMessage(await scanReceipt(data))
  } catch {
    self.postMessage(null)
  }
}
