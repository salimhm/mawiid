import type { type_azimuth_plan_input } from '@agents/constant/types'
import type { type_gate_proposal, type_gate_result, type_gate_status } from '@module/main/gate/gate.dto'

export type azimuth_gate = {
  url: string
  token: string
  fetch?: (request: Request) => Promise<Response>
}

export type azimuth_gate_caller = { tenant_id: string; room_uid: string; user_id: number }

export function azimuth_gate_config(env: Record<string, string | undefined> = process.env): azimuth_gate | null {
  const url = env.PURPOSE_GATE_URL?.trim()
  const token = env.GATE_SERVICE_TOKEN?.trim()
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null
}

async function azimuth_gate_call<T>(gate: azimuth_gate, path: string, body: unknown, signal: AbortSignal): Promise<T> {
  const request = new Request(`${gate.url}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${gate.token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  const response = await (gate.fetch ?? fetch)(request)
  if (!response.ok) throw Object.assign(new Error(`The gate answered ${response.status}`), { name: 'GateError', status: response.status })
  return ((await response.json()) as { data: T }).data
}

export function azimuth_gate_status(gate: azimuth_gate, signal: AbortSignal) {
  return azimuth_gate_call<type_gate_status>(gate, '/gate/status', undefined, signal)
}

export function azimuth_query_propose(gate: azimuth_gate, caller: azimuth_gate_caller, plan: type_azimuth_plan_input, signal: AbortSignal) {
  return azimuth_gate_call<type_gate_proposal>(gate, '/gate/propose', { ...caller, plan }, signal)
}

export function azimuth_query_execute_gated(gate: azimuth_gate, caller: azimuth_gate_caller, query_id: string, signal: AbortSignal) {
  return azimuth_gate_call<type_gate_result>(gate, '/gate/execute', { ...caller, query_id }, signal)
}
