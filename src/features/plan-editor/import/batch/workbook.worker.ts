import { readWorkbook } from '../sheets'

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    self.postMessage({ sheets: readWorkbook(await file.arrayBuffer()) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'INVALID_FILE' })
  }
}
