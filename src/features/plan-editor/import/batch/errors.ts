import { ApiException } from '../../../../api/client'
import { S } from '../../../../i18n/strings'
import { importError } from '../importFlow'

// The server answered no. Offline, a timeout, throttling and 5xx leave the result unknown.
export const refused = (e: unknown): e is ApiException =>
  e instanceof ApiException && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)

export function batchError(e: unknown) {
  if (e instanceof ApiException) {
    const t = S.batch
    switch (e.code) {
      case 'IMPORT_ITEM_LIMIT':
        return t.full
      case 'PLAN_NOT_DELETABLE':
        return t.locked
      case 'IMPORT_ITEM_NOT_FOUND':
        return t.missing
      case 'VALIDATION_ERROR':
        return t.invalid
      case 'SERVICE_UNAVAILABLE':
      case 'MODEL_BUSY':
        return S.sheetImport.reasons.MODEL_BUSY
    }
    if (e.status >= 500) return S.sheetImport.reasons.MODEL_BUSY
  }
  if (e instanceof TypeError) return S.sheetImport.reasons.MODEL_BUSY
  return importError(e)
}
