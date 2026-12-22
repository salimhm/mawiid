export function create_model_gateway(runtime: URL) {
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const models = request.method === 'GET' && pathname === '/v1/models'
    const completion = request.method === 'POST' && pathname === '/v1/chat/completions'
    if (!models && !completion) return new Response(null, { status: 404 })

    const headers = new Headers()
    for (const name of ['authorization', 'content-type', 'accept']) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }

    try {
      return await fetch(new URL(pathname, runtime), {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'error',
        signal: request.signal,
      })
    } catch {
      return Response.json({ error: { message: 'Model runtime unavailable' } }, { status: 502 })
    }
  }
}

if (import.meta.main) {
  const runtime = new URL(process.env.MODEL_RUNTIME_URL || 'http://127.0.0.1:8000')
  if (!['http:', 'https:'].includes(runtime.protocol)) throw new Error('MODEL_RUNTIME_URL must use HTTP or HTTPS')
  Bun.serve({
    hostname: process.env.MODEL_GATEWAY_HOST || '127.0.0.1',
    port: 8080,
    idleTimeout: 120,
    fetch: create_model_gateway(runtime),
    error: () => new Response(null, { status: 500 }),
  })
}
