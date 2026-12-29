import { MAX_WORKBOOK_BYTES, type ImportSheet } from '../sheets'
import type { Origin } from './groups'
import type { Store, Job } from './queue'

export function parse(file: File): Promise<ImportSheet[]> {
  if (file.size > MAX_WORKBOOK_BYTES) return Promise.reject(new Error('WORKBOOK_TOO_LARGE'))
  if (!/\.(xls[x]?|csv|et)$/i.test(file.name)) return Promise.reject(new Error('INVALID_FILE'))
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./workbook.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (data.error) reject(new Error(data.error))
      else resolve(data.sheets)
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('INVALID_FILE'))
    }
    worker.postMessage(file)
  })
}

// The raw File is structured-cloned by IndexedDB. Rebuild its expanded cells in the worker on resume.
export function browserStore(coach: string): Store {
  const prefix = 'meetpr:imports:' + coach + ':'
  // Never store a Job under the metadata key. Only order and provenance survive completion.
  const orderPrefix = 'meetpr:import-order:' + coach + ':'
  const intentPrefix = 'meetpr:import-assign:' + coach + ':'
  const db = openDatabase()
  async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await db
    return new Promise((resolve, reject) => {
      const tx = database.transaction('jobs', mode)
      const request = action(tx.objectStore('jobs'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  }
  return {
    list: () => run<Job[]>('readonly', (store) => store.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))),
    save: async (j) => {
      await run('readwrite', (store) => store.put(j, prefix + j.id))
    },
    remove: async (id) => {
      await run('readwrite', (store) => store.delete(prefix + id))
    },
    orders: async () => {
      const entries = await run<[string, number | Origin][]>('readonly', (store) =>
        store.getAll(IDBKeyRange.bound(orderPrefix, orderPrefix + '\uffff')),
      )
      return new Map(entries)
    },
    setOrder: async (key, order, origin) => {
      if (order === null) await run('readwrite', (store) => store.delete(orderPrefix + key))
      else
        await run('readwrite', (store) =>
          store.put(
            [key, origin ? { order, filename: origin.filename, fileId: origin.fileId } : order],
            orderPrefix + key,
          ),
        )
    },
    intents: async () => {
      const pending = await run<{ label: string; id: string }[]>('readonly', (store) =>
        store.getAll(IDBKeyRange.bound(intentPrefix, intentPrefix + '\uffff')),
      )
      return new Map(pending.map(({ label, id }) => [label, id]))
    },
    setIntent: async (label, id) => {
      if (id === null) await run('readwrite', (store) => store.delete(intentPrefix + label))
      else await run('readwrite', (store) => store.put({ label, id, order: Date.now() }, intentPrefix + label))
    },
  }
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('meetpr-imports', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('jobs')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
    open.onblocked = () => reject(new Error('BLOCKED'))
  })
}

export function isExpiredRecord(record: unknown) {
  const value = Array.isArray(record) ? record[1] : record
  const time = typeof value === 'number' ? value : value?.order
  return typeof time === 'number' && time < Date.now() - 30 * 86400000
}

// Account-independent retention sweep. Iterate one record at a time, including legacy [key, order] pairs.
export async function cleanExpiredImports() {
  const db = await openDatabase()
  try {
    const tx = db.transaction('jobs', 'readwrite')
    const cursor = tx.objectStore('jobs').openCursor()
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return
      if (isExpiredRecord(row.value)) row.delete()
      row.continue()
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
