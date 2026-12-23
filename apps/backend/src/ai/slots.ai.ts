// The model calls the agents service may have in flight, shared by every profile (guideline
// §5.5): three at most, so vLLM's fourth slot stays free, and a waiting call with a lower
// priority number goes first. ai_profile[...].priority: anis_voice 0, ..., anis_scribe 3.
export type ai_slots = ReturnType<typeof create_ai_slots>

export function create_ai_slots(max = 3) {
  let used = 0
  let order = 0
  const waiting: { priority: number; order: number; grant: () => void }[] = []

  const next = () => {
    while (used < max && waiting.length) {
      waiting.sort((a, b) => a.priority - b.priority || a.order - b.order)
      used++
      waiting.shift()!.grant()
    }
  }

  return {
    get in_flight() {
      return used
    },
    get queued() {
      return waiting.length
    },
    async run<T>(priority: number, work: () => Promise<T>): Promise<T> {
      await new Promise<void>((grant) => {
        waiting.push({ priority, order: order++, grant })
        next()
      })
      try {
        return await work()
      } finally {
        used--
        next()
      }
    },
  }
}
