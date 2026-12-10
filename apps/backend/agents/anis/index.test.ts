import { afterEach, describe, expect, test } from 'bun:test'
import { ai_router } from '@agents/workflow/router'

// The LiveKit client (used by the Clerk's alerts) reads its address when loaded.
process.env.LIVEKIT_URL ||= 'http://localhost:7880'
const { agent_anis } = await import('@agents/anis')

const tenant_before = process.env.MAWIID_TENANT_ID

afterEach(() => {
  if (tenant_before === undefined) delete process.env.MAWIID_TENANT_ID
  else process.env.MAWIID_TENANT_ID = tenant_before
})

describe('agent_anis (the workflow entry)', () => {
  test('the router sends agenda questions to Anis', () => {
    expect(ai_router('Anis, did we cover the agenda?').agent).toBe('anis')
  })

  test('refuses another tenant before reading any vault or calling the model', async () => {
    process.env.MAWIID_TENANT_ID = 'tenant_a'
    const result = await agent_anis({ tenant_id: 'tenant_b', meeting_id: 'room_x', text: 'Did we cover the budget?' })
    expect(result.text).toBe('Anis cannot answer for another company.')
  })
})
