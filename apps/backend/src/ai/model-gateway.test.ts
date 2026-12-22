import { expect, test } from 'bun:test'
import { create_model_gateway } from '@ai/model-gateway'

test('model gateway forwards chat and models without offering other runtime routes', async () => {
  const calls: string[] = []
  const runtime = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      calls.push(new URL(request.url).pathname)
      if (request.method === 'POST') {
        expect(request.headers.get('authorization')).toBe('Bearer test')
        expect(await request.json()).toEqual({ model: 'qwen2.5-7b-instruct' })
      }
      return Response.json({ ok: true })
    },
  })
  try {
    const gateway = create_model_gateway(runtime.url)
    expect(await (await gateway(new Request('http://gateway/v1/models'))).json()).toEqual({ ok: true })
    expect((await gateway(new Request('http://gateway/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'qwen2.5-7b-instruct' }),
    }))).status).toBe(200)
    expect((await gateway(new Request('http://gateway/metrics'))).status).toBe(404)
    expect(calls).toEqual(['/v1/models', '/v1/chat/completions'])
  } finally {
    runtime.stop(true)
  }
})
