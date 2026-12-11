// What the agents service may write to its logs about a failed model call: the error's name,
// never its message. A model or SDK error can quote the prompt, the transcript or the answer,
// and prompt text never goes to logs (red line 11, sprint plan "no prompt text in logs").
export function ai_error_name(error: unknown) {
  if (error && typeof error === 'object') {
    const name = (error as { name?: unknown }).name
    if (typeof name === 'string' && /^[\w.-]{1,80}$/.test(name)) return name
  }
  return typeof error === 'string' ? 'Error' : 'UnknownError'
}

// VoltAgent's own logger writes the error message and, at debug level, the input and output of
// each call. The agents get this one instead: warnings and errors only, the message and a few
// id and timing fields, and an error by its name. Nothing else of the context is written.
export function ai_failure_reason(error: unknown): 'timeout' | 'invalid' | 'error' {
  const name = (error as { name?: string })?.name
  if (name === 'TimeoutError' || name === 'AbortError' || String(error).includes('aborted')) return 'timeout'
  if (name === 'AI_NoObjectGeneratedError' || String(error).includes('did not match schema')) return 'invalid'
  return 'error'
}

type agent_logger = NonNullable<ConstructorParameters<typeof import('@voltagent/core').Agent>[0]['logger']>
const agent_log_fields = ['event', 'component', 'agentId', 'modelName', 'operationId', 'executionId', 'duration', 'toolName', 'status'] as const

export function ai_agent_logger(bindings: Record<string, unknown> = {}): agent_logger {
  const write = (level: 'warn' | 'error') => (message: string, context?: object) => {
    const all = { ...bindings, ...(context as Record<string, unknown> | undefined) }
    const safe: Record<string, unknown> = {}
    for (const field of agent_log_fields)
      if (typeof all[field] === 'string' || typeof all[field] === 'number') safe[field] = all[field]
    if (all.error !== undefined) safe.error = ai_error_name(all.error)
    console[level](`[agent] ${level.toUpperCase()} ${String(message).slice(0, 120)}`, JSON.stringify(safe))
  }
  const quiet = () => {}
  return {
    trace: quiet,
    debug: quiet,
    info: quiet,
    warn: write('warn'),
    error: write('error'),
    fatal: write('error'),
    child: (more) => ai_agent_logger({ ...bindings, ...more }),
  }
}
