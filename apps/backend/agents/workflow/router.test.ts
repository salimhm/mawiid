import { describe, expect, test } from 'bun:test';
import { ai_router } from '@agents/workflow/router';

describe('ai_router', () => {
  test('a name wins over every other rule, Adel included (book §7.4 step 1)', () => {
    expect(ai_router('Azimuth, did we cover the agenda?')).toEqual({ agent: 'azimuth', reason: 'name' });
    expect(ai_router('Adel, is this ok?')).toEqual({ agent: 'adel', reason: 'name' });
    expect(ai_router('What did Adel flag?')).toEqual({ agent: 'adel', reason: 'name' });
    expect(ai_router('عادل، واش كاين شي مشكل؟')).toEqual({ agent: 'adel', reason: 'name' });
    expect(ai_router('Anis, are we compliant?')).toEqual({ agent: 'anis', reason: 'name' });
    // A word that only contains the name is not the name.
    expect(ai_router('What did Adeline say?')).toEqual({ agent: 'anis', reason: 'default' });
  });

  test('agenda and goal questions go to Anis', () => {
    expect(ai_router('Did we forget anything on the agenda?')).toEqual({ agent: 'anis', reason: 'meeting_scope' });
    expect(ai_router("Avons-nous couvert l'ordre du jour ?")).toEqual({ agent: 'anis', reason: 'meeting_scope' });
    expect(ai_router('واش نسينا شي حاجة؟')).toEqual({ agent: 'anis', reason: 'meeting_scope' });
  });

  test('Azimuth is called by every spelling speech-to-text writes', () => {
    expect(ai_router('Azimut, quel est le budget ?')).toEqual({ agent: 'azimuth', reason: 'name' });
    expect(ai_router('أزيموت، شحال المبيعات؟')).toEqual({ agent: 'azimuth', reason: 'name' });
    expect(ai_router('ازيموت شحال المبيعات')).toEqual({ agent: 'azimuth', reason: 'name' });
    expect(ai_router('Anis, what were Q3 sales?')).toEqual({ agent: 'anis', reason: 'name' });
  });

  test('a data intent with a whole-word catalog term goes to Azimuth', () => {
    expect(ai_router('What were the Q3 sales in Casablanca?', ['Q3 sales'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    expect(ai_router('What were the Q3 sales in Casablanca?', ['sales'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    expect(ai_router('Combien de ventes à Rabat ?', ['ventes'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    expect(ai_router("Quel est le chiffre d’affaires 2026 ?", ["chiffre d'affaires"])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    expect(ai_router('شحال المبيعات ف كازا؟', ['المبيعات'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
  });

  test('a data question on a view term goes to Azimuth before the agenda words', () => {
    expect(ai_router('Did we cover the Q3 sales?', ['sales'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    expect(ai_router('Did we cover the sales?', ['sales'])).toEqual({ agent: 'anis', reason: 'meeting_scope' });
  });

  test('a term alone, or inside a word, stays with Anis', () => {
    expect(ai_router('What did Karim say about the budget?', ['budget'])).toEqual({ agent: 'anis', reason: 'default' });
    expect(ai_router('combien de wholesales ?', ['sales'])).toEqual({ agent: 'anis', reason: 'default' });
    expect(ai_router('What were the Q3 sales in Casablanca?')).toEqual({ agent: 'anis', reason: 'default' });
  });

  test('"are we allowed", "are we compliant" go to Adel, in the three languages (book §7.4 step 4)', () => {
    for (const text of [
      'Are we compliant?',
      'Are we allowed to record this?',
      'Is this compliant with GDPR?',
      'Can we share that with the vendor?',
      'Sommes-nous conformes ?',
      'Est-ce autorisé de partager ce fichier ?',
      'A-t-on le droit de garder ces données ?',
      'Où en est la conformité ?',
      'واش مسموح لينا نسجلو؟',
      'هل يحق لنا مشاركة هذا الملف؟',
    ])
      expect(ai_router(text)).toEqual({ agent: 'adel', reason: 'compliance' });
  });

  test('the agenda and the catalog still come first', () => {
    expect(ai_router('Did we cover the compliance goals?')).toEqual({ agent: 'anis', reason: 'meeting_scope' });
    expect(ai_router('Is this compliant with the Q3 sales view?', ['Q3 sales'])).toEqual({ agent: 'azimuth', reason: 'catalog' });
    // Not a compliance question: "conformément", "allowance".
    expect(ai_router('Conformément au plan, on avance.')).toEqual({ agent: 'anis', reason: 'default' });
    expect(ai_router('What is the travel allowance?')).toEqual({ agent: 'anis', reason: 'default' });
  });

  test('anything else goes to Anis', () => {
    expect(ai_router('What did Karim say about the budget?')).toEqual({ agent: 'anis', reason: 'default' });
  });
});
