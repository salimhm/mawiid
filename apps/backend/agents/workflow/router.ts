import { ai_router_compliance, ai_router_data_intent, ai_router_meeting_scope, ai_router_name, type type_ai_route } from '@agents/constant/types';

export function ai_router_normalize(text: string) {
  return text.normalize('NFKC').replace(/[أإآ]/g, 'ا').toLowerCase();
}

export function ai_router_fold(text: string) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function ai_router_escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function ai_router_term_match(text: string, terms: readonly string[]) {
  const folded = ai_router_fold(text);
  return terms.some((term) => {
    const word = ai_router_fold(term).replace(/^ال(?=\p{L}{2})/u, '');
    if (word.length < 2) return false;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:[وبفل]?ال)?${ai_router_escape(word)}s?(?![\\p{L}\\p{N}])`, 'u');
    return pattern.test(folded);
  });
}

export function ai_router_data_question(text: string) {
  const folded = ai_router_fold(text);
  return ai_router_data_intent.some((pattern) => pattern.test(folded));
}

export function ai_router(text: string, catalog_term: readonly string[] = []): type_ai_route {
  const normalized = ai_router_normalize(text);
  const named = ai_router_name.find((entry) => entry.pattern.test(normalized));
  if (named) return { agent: named.agent, reason: 'name' };
  if (ai_router_data_question(text) && ai_router_term_match(text, catalog_term)) return { agent: 'azimuth', reason: 'catalog' };
  if (ai_router_meeting_scope.some((pattern) => pattern.test(normalized))) {
    return { agent: 'anis', reason: 'meeting_scope' };
  }
  // Book §7.4 step 4: "are we allowed", "are we compliant", "what did Adel flag" go to Adel.
  if (ai_router_compliance.some((pattern) => pattern.test(normalized))) return { agent: 'adel', reason: 'compliance' };
  return { agent: 'anis', reason: 'default' };
}
