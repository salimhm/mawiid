import { afterEach, describe, expect, test } from 'bun:test'
import type { Tool } from '@voltagent/core'
import { lib_error } from '@lib/error.lib'
import { ai_broker } from '@ai/broker.ai'
import { ai_profile, ai_profile_settings, ai_tool_name, type type_ai_profile } from '@ai/profile.ai'
import { clerk_closing_settings } from '@agents/anis/clerk/clerk.ai'

const fake_tool = (name: string) => ({ name }) as unknown as Tool<any, any>
const all_tools = Object.fromEntries(ai_tool_name.map((name) => [name, fake_tool(name)]))

describe('ai_profile', () => {
  test('has the five MVP1 profiles', () => {
    expect(Object.keys(ai_profile).sort()).toEqual(
      ['adel_explainer', 'anis_scribe', 'anis_voice', 'azimuth_planner', 'azimuth_speaker'].sort(),
    )
  })

  test('no profile hands a write, a query execution or another agent tool to the model', () => {
    for (const config of Object.values(ai_profile)) {
      for (const name of config.tools) {
        expect(name).not.toMatch(/write|execute|query_/)
      }
    }
    expect(ai_profile.azimuth_speaker.tools).toEqual([])
    expect(ai_profile.adel_explainer.tools).toEqual(['policy_list_clauses'])
  })

  test('a person waiting comes first, the recap last', () => {
    expect(ai_profile.anis_voice.priority).toBeLessThan(ai_profile.adel_explainer.priority)
    expect(ai_profile.adel_explainer.priority).toBeLessThan(ai_profile.azimuth_planner.priority)
    expect(ai_profile.azimuth_planner.priority).toBeLessThan(ai_profile.anis_scribe.priority)
  })
})

describe('ai_broker', () => {
  test('allows only the tools of the profile', () => {
    expect(() => ai_broker.check('anis_voice', 'meeting_search_transcript')).not.toThrow()
    const thrown = (run: () => void) => {
      try {
        run()
      } catch (error) {
        return error
      }
      return null
    }
    expect(thrown(() => ai_broker.check('adel_explainer', 'meeting_search_transcript'))).toBe(lib_error.tool_denied)
    expect(thrown(() => ai_broker.check('anis_voice', 'catalog_list_views'))).toBe(lib_error.tool_denied)
  })

  test('denies unknown tools and unknown profiles', () => {
    expect(ai_broker.allowed('anis_voice', 'query_execute_gated')).toBe(false)
    expect(ai_broker.allowed('nexus' as type_ai_profile, 'meeting_get_clock')).toBe(false)
  })

  test('hands the model exactly the profile tools, in order', () => {
    const tools = ai_broker.tools('anis_scribe', all_tools) as unknown as { name: string }[]
    expect(tools.map((tool) => tool.name)).toEqual([...ai_profile.anis_scribe.tools])
  })

  test('fails closed when a profile names a tool that is not built', () => {
    expect(() => ai_broker.tools('anis_voice', {})).toThrow(/meeting_get_agenda/)
    expect(ai_broker.tools('azimuth_speaker', {})).toEqual([])
  })
})

describe('ai_model', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  test('refuses to run without the local model settings', async () => {
    delete process.env.LOCAL_LLM_BASE_URL
    delete process.env.LOCAL_LLM_MODEL
    const { ai_model } = await import('@agents/registery')
    expect(() => ai_model()).toThrow()
  })

  test('uses the local provider and the model id from the environment', async () => {
    process.env.LOCAL_LLM_BASE_URL = 'http://172.17.0.1:8001/v1'
    process.env.LOCAL_LLM_MODEL = 'qwen3-30b-a3b'
    process.env.LOCAL_LLM_BASE_API_KEY = 'test'
    const { ai_model } = await import('@agents/registery')
    const model = ai_model() as unknown as { modelId: string; provider: string }
    expect(model.modelId).toBe('qwen3-30b-a3b')
    expect(model.provider).toContain('local')
  })
})

describe('deployment settings (architecture §10)', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
  })

  test('profile defaults, overridable per install, bad values ignored', () => {
    expect(ai_profile_settings('anis_voice')).toEqual({ temperature: 0.2, max_tokens: 600, timeout_ms: 8_000 })
    process.env.AI_ANIS_VOICE_TEMPERATURE = '0.05'
    process.env.AI_ANIS_VOICE_TIMEOUT_MS = '9000'
    process.env.AI_ANIS_VOICE_MAX_TOKENS = 'lots'
    expect(ai_profile_settings('anis_voice')).toEqual({ temperature: 0.05, max_tokens: 600, timeout_ms: 9000 })
  })

  test('the closing alert threshold is a tenant setting', () => {
    expect(clerk_closing_settings({})).toEqual({ minutes: 5, fraction: 0.2 })
    expect(clerk_closing_settings({ ANIS_CLOSING_MINUTES: '7', ANIS_CLOSING_FRACTION: '0.25' })).toEqual({ minutes: 7, fraction: 0.25 })
    expect(clerk_closing_settings({ ANIS_CLOSING_MINUTES: '-1', ANIS_CLOSING_FRACTION: '2' })).toEqual({ minutes: 5, fraction: 0.2 })
  })
})
