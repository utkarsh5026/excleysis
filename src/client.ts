import { startWorker } from './startWorker'
import type { Api } from './worker'

export const ACCEPT = '.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.txt,.json,.jsonl,.ndjson'

// Reading a large file takes seconds of pure computation. A worker does it on another thread, so the page stays responsive.
const worker = startWorker()
const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()
let nextId = 0

worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
  const { id, result, error } = e.data
  const p = pending.get(id)
  pending.delete(id)
  if (error !== undefined) p?.reject(new Error(error))
  else p?.resolve(result as never)
}
worker.onerror = () => {
  for (const p of pending.values()) p.reject(new Error('The file reader stopped, probably because it ran out of memory'))
  pending.clear()
}

export function call<M extends keyof Api>(method: M, ...args: Parameters<Api[M]>): Promise<ReturnType<Api[M]>> {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    worker.postMessage({ id, method, args })
  })
}
