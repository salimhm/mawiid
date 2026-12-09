import { describe, expect, test } from 'bun:test';
import { ai_router } from '@agents/workflow/router';

describe('ai_router', () => {
  test('a name wins over every other rule, and Adel is never routed', () => {
    expect(ai_router('Azimuth, did we cover the agenda?')).toEqual({ agent: 'azimuth', reason: 'name' });
    expect(ai_router('Adel, is this ok?')).toEqual({ agent: 'anis', reason: 'default' });
  });

  test('agenda and goal questions go to Anis', () => {
    expect(ai_router('Did we forget anything on the agenda?')).toEqual({ agent: 'anis', reason: 'meeting_scope' });
    expect(ai_router("Avons-nous couvert l'ordre du jour ?")).toEqual({ agent: 'anis', reason: 'meeting_scope' });
    expect(ai_router('واش نسينا شي حاجة؟')).toEqual({ agent: 'anis', reason: 'meeting_scope' });
  });

  test('a catalog term goes to Azimuth', () => {
    expect(ai_router('What were the Q3 sales in Casablanca?', ['Q3 sales'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
  });

  test('anything else goes to Anis', () => {
    expect(ai_router('What did Karim say about the budget?')).toEqual({ agent: 'anis', reason: 'default' });
  });
});
