import { ai_router_compliance, ai_router_meeting_scope, ai_router_name, type type_ai_route } from '@agents/constant/types';

function ai_router_normalize(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

export function ai_router(text: string, catalog_term: string[] = []): type_ai_route {
  const normalized = ai_router_normalize(text);
  const named = ai_router_name.find((entry) => entry.pattern.test(normalized));
  if (named) return { agent: named.agent, reason: 'name' };
  if (ai_router_meeting_scope.some((pattern) => pattern.test(normalized))) {
    return { agent: 'anis', reason: 'meeting_scope' };
  }
  const term = catalog_term.map(ai_router_normalize).filter((entry) => entry.length > 0);
  if (term.some((entry) => normalized.includes(entry))) return { agent: 'azimuth', reason: 'catalog' };
  if (ai_router_compliance.some((pattern) => pattern.test(normalized))) return { agent: 'adel', reason: 'compliance' };
  return { agent: 'anis', reason: 'default' };
}
