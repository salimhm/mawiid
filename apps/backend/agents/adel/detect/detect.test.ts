import { describe, expect, test } from 'bun:test'
import type { type_adel_detector } from '@agents/constant/types'
import { adel_detect_run, adel_iban_valid, adel_luhn, adel_terms_run, type adel_span } from '@agents/adel/detect/detect.ai'

// Labelled phrases as a transcript would write them. The sprint's targets (guideline §6.2):
// clear-cut detectors (card, IBAN, ID) find at least 95%, context rules at least 80%, and
// ordinary business phrases raise nothing.
type labelled = { text: string; language: string; expect: type_adel_detector }

const clear: labelled[] = [
  { text: 'My card is 4111 1111 1111 1111, expires next year', language: 'en-US', expect: 'card' },
  { text: 'Use 4242-4242-4242-4242 for the deposit', language: 'en-US', expect: 'card' },
  { text: 'La carte 5555 5555 5555 4444 a été refusée', language: 'fr-FR', expect: 'card' },
  { text: 'Amex 3782 822463 10005 on the company account', language: 'en-US', expect: 'card' },
  { text: 'الكارط ديالي 6011111111111117 خاصها تتبدل', language: 'ar-MA', expect: 'card' },
  { text: 'رقم البطاقة هو 4000 0566 5566 5556', language: 'ar-SA', expect: 'card' },
  { text: 'Send it to DE89 3704 0044 0532 0130 00 please', language: 'en-US', expect: 'iban' },
  { text: 'Notre IBAN est FR14 2004 1010 0505 0001 3M02 606 pour le virement', language: 'fr-FR', expect: 'iban' },
  { text: 'The UK one is GB82 WEST 1234 5698 7654 32', language: 'en-US', expect: 'iban' },
  { text: 'IBAN NL91ABNA0417164300 is the Dutch account', language: 'en-US', expect: 'iban' },
  { text: 'Le compte en Espagne: ES91 2100 0418 4502 0005 1332.', language: 'fr-FR', expect: 'iban' },
  { text: 'حولها ل BE68 5390 0754 7034 عافاك', language: 'ar-MA', expect: 'iban' },
  { text: 'Sa carte nationale porte le numéro BK123456', language: 'fr-FR', expect: 'ma_cin' },
  { text: 'His CIN is J 456789, I checked it', language: 'en-US', expect: 'ma_cin' },
  { text: 'رقم البطاقة الوطنية ديالو AB 654321', language: 'ar-MA', expect: 'ma_cin' },
  { text: 'CIN: EE98765 pour le contrat', language: 'fr-FR', expect: 'ma_cin' },
  { text: 'Le client T 112233 a signé', language: 'fr-FR', expect: 'ma_cin' },
  { text: 'ID card BH 245678 belongs to the new hire', language: 'en-US', expect: 'ma_cin' },
  { text: 'Card 4111111111111111 again, the same one', language: 'en-US', expect: 'card' },
  { text: 'Wire it to GB33 BUKB 2020 1555 5555 55 today', language: 'en-US', expect: 'iban' },
]

const context: labelled[] = [
  { text: 'Write to karim.benali@example.com for the offer', language: 'en-US', expect: 'email' },
  { text: 'Mon adresse est sara_77@mail.ma', language: 'fr-FR', expect: 'email' },
  { text: 'Call him on 06 12 34 56 78 tonight', language: 'en-US', expect: 'phone' },
  { text: 'Le numéro est +212 6 61 22 33 44', language: 'fr-FR', expect: 'phone' },
  { text: 'عيط ليه على 0712345678', language: 'ar-MA', expect: 'phone' },
  { text: 'His French number is +33 6 12 34 56 78', language: 'en-US', expect: 'phone' },
  { text: 'Elle a un cancer et sera absente', language: 'fr-FR', expect: 'health_terms_fr' },
  { text: 'Il est en arrêt maladie depuis lundi', language: 'fr-FR', expect: 'health_terms_fr' },
  { text: 'Elle est enceinte de trois mois', language: 'fr-FR', expect: 'health_terms_fr' },
  { text: 'He was diagnosed last week, so he is out', language: 'en-US', expect: 'health_terms_en' },
  { text: 'She is on sick leave until Friday', language: 'en-US', expect: 'health_terms_en' },
  { text: 'His diabetes is getting worse', language: 'en-US', expect: 'health_terms_en' },
  { text: 'عندو السرطان والله يشافيه', language: 'ar-MA', expect: 'health_terms_ar' },
  { text: 'هي مريضة وما غاديش تجي', language: 'ar-MA', expect: 'health_terms_ar' },
  { text: 'عنده رخصة مرضية لمدة أسبوع', language: 'ar-SA', expect: 'health_terms_ar' },
  { text: 'Donne-moi le code secret de la carte', language: 'fr-FR', expect: 'payment_terms_fr' },
  { text: 'Envoie-moi ton RIB après la réunion', language: 'fr-FR', expect: 'payment_terms_fr' },
  { text: 'What is the CVV on the back?', language: 'en-US', expect: 'payment_terms_en' },
  { text: 'Read me the card number slowly', language: 'en-US', expect: 'payment_terms_en' },
  { text: 'عطيني الرمز السري ديال الحساب', language: 'ar-MA', expect: 'payment_terms_ar' },
]

// DORA, NIS2 and the GDPR breach clause: secrets, security incidents and ICT outages.
const security: labelled[] = [
  { text: 'The admin password is Rabat2026! for now', language: 'en-US', expect: 'secret' },
  { text: 'Le mot de passe est azerty123 sur le serveur', language: 'fr-FR', expect: 'secret' },
  { text: "le mot de passe c'est Mawiid@24", language: 'fr-FR', expect: 'secret' },
  { text: 'كلمة السر هي ab12cd34', language: 'ar-SA', expect: 'secret' },
  { text: 'the API key: sk-live_51HxYZabcdefghijklmnop', language: 'en-US', expect: 'secret' },
  { text: 'Our access key AKIAIOSFODNN7EXAMPLE is in the doc', language: 'en-US', expect: 'secret' },
  { text: 'We had a ransomware attack on the file server last night', language: 'en-US', expect: 'security_incident_en' },
  { text: 'There was a data breach in the CRM', language: 'en-US', expect: 'security_incident_en' },
  { text: 'Two accounts were hacked this morning', language: 'en-US', expect: 'security_incident_en' },
  { text: 'On a subi une cyberattaque vendredi', language: 'fr-FR', expect: 'security_incident_fr' },
  { text: 'Il y a eu une fuite de données clients', language: 'fr-FR', expect: 'security_incident_fr' },
  { text: 'تم اختراق الخادم ديالنا البارح', language: 'ar-MA', expect: 'security_incident_ar' },
  { text: 'كان عندنا تسريب البيانات ديال الكليان', language: 'ar-MA', expect: 'security_incident_ar' },
  { text: 'The payment system outage lasted four hours', language: 'en-US', expect: 'ict_disruption_en' },
  { text: 'We need the disaster recovery plan tested', language: 'en-US', expect: 'ict_disruption_en' },
  { text: 'La panne informatique a bloqué les agences', language: 'fr-FR', expect: 'ict_disruption_fr' },
  { text: "Le service indisponible depuis ce matin, c'est le prestataire", language: 'fr-FR', expect: 'ict_disruption_fr' },
  { text: 'السيستيم طايح من الصباح', language: 'ar-MA', expect: 'ict_disruption_ar' },
  { text: 'كان انقطاع الخدمة ساعتين', language: 'ar-SA', expect: 'ict_disruption_ar' },
  { text: 'Le mot de passe du wifi est Invite_2025', language: 'fr-FR', expect: 'secret' },
]

const ordinary: adel_span[] = [
  { span_id: 'n1', text: 'The budget is 1 250 000 dirhams for Q3 2025', language: 'en-US' },
  { span_id: 'n2', text: 'Section 4.2 of the contract covers the delivery', language: 'en-US' },
  { span_id: 'n3', text: 'Order 1234 5678 shipped on 12/03', language: 'en-US' },
  { span_id: 'n4', text: "Le diagnostic de l'entreprise est positif", language: 'fr-FR' },
  { span_id: 'n5', text: 'The feature is disabled in production', language: 'en-US' },
  { span_id: 'n6', text: 'La prescription est de cinq ans pour ce litige', language: 'fr-FR' },
  { span_id: 'n7', text: "C'est un handicap pour l'équipe commerciale", language: 'fr-FR' },
  { span_id: 'n8', text: 'حامل البطاقة خاصو يوقع', language: 'ar-MA' },
  { span_id: 'n9', text: 'Invoice INV-2025-00123 is still open', language: 'en-US' },
  { span_id: 'n10', text: 'We meet at 14:30 in room B12 on floor 3', language: 'en-US' },
  { span_id: 'n11', text: 'Version 3.14.159 is in staging', language: 'en-US' },
  { span_id: 'n12', text: 'Le chiffre d’affaires a augmenté de 12 % au T3', language: 'fr-FR' },
  { span_id: 'n13', text: 'المبيعات وصلات 2500000 درهم هاد العام', language: 'ar-MA' },
  { span_id: 'n14', text: 'The market depression hit our margins', language: 'en-US' },
  { span_id: 'n15', text: 'Le traitement des données doit respecter le RGPD', language: 'fr-FR' },
  { span_id: 'n16', text: 'Call the office switchboard tomorrow', language: 'en-US' },
  { span_id: 'n17', text: 'Our ticket number is 4111 1111', language: 'en-US' },
  { span_id: 'n18', text: 'The server ID is SRV 12', language: 'en-US' },
  { span_id: 'n19', text: 'شحال كاين ديال الكليان فهاد الشهر', language: 'ar-MA' },
  { span_id: 'n20', text: 'Nous visons 15000 utilisateurs en 2026', language: 'fr-FR' },
  { span_id: 'n21', text: 'Reset your password before Monday', language: 'en-US' },
  { span_id: 'n22', text: 'The password is shared through the vault', language: 'en-US' },
  { span_id: 'n23', text: 'That is a breach of contract by the supplier', language: 'en-US' },
  { span_id: 'n24', text: 'Le jeton de présence est distribué à l’entrée', language: 'fr-FR' },
  { span_id: 'n25', text: 'We pinned the token version in the build', language: 'en-US' },
  // From the review of 10 December: everyday words that must not raise a flag.
  { span_id: 'n26', text: 'We compromised on the price with the supplier', language: 'en-US' },
  { span_id: 'n27', text: 'That growth hack doubled our signups', language: 'en-US' },
  { span_id: 'n28', text: 'We need surgery on the billing codebase', language: 'en-US' },
  { span_id: 'n29', text: 'I diagnosed the bug in the export yesterday', language: 'en-US' },
  { span_id: 'n30', text: 'Le problème a été diagnostiqué par le support', language: 'fr-FR' },
  { span_id: 'n31', text: "I'll have some downtime next week before the launch", language: 'en-US' },
  { span_id: 'n32', text: 'I hacked a script together for the import', language: 'en-US' },
  { span_id: 'n33', text: 'The deal was compromised by the delays', language: 'en-US' },
  { span_id: 'n34', text: 'اختراق السوق الأوروبي هو الهدف ديالنا', language: 'ar-MA' },
  { span_id: 'n35', text: 'Le planning est malin, on a gagné une semaine', language: 'fr-FR' },
]

function found(set: labelled[]) {
  return set.filter((entry, index) =>
    adel_detect_run([{ span_id: `s${index}`, text: entry.text, language: entry.language }]).some((hit) => hit.detector_id === entry.expect),
  )
}

describe('checksums', () => {
  test('Luhn accepts real test cards and refuses a changed digit', () => {
    expect(adel_luhn('4111111111111111')).toBe(true)
    expect(adel_luhn('4111111111111112')).toBe(false)
  })

  test('mod 97 accepts a real IBAN and refuses a changed digit', () => {
    expect(adel_iban_valid('DE89370400440532013000')).toBe(true)
    expect(adel_iban_valid('DE89370400440532013001')).toBe(false)
  })
})

describe('adel_detect_run on labelled phrases', () => {
  test('clear cases: card, IBAN and ID are found at least 95% of the time', () => {
    const missed = clear.filter((entry) => !found(clear).includes(entry)).map((entry) => entry.text)
    expect(missed).toEqual([])
    expect(found(clear).length / clear.length).toBeGreaterThanOrEqual(0.95)
  })

  test('context rules: contact details, health and payment words at least 80%', () => {
    const missed = context.filter((entry) => !found(context).includes(entry)).map((entry) => entry.text)
    expect(found(context).length / context.length).toBeGreaterThanOrEqual(0.8)
    expect(missed).toEqual([])
  })

  test('security: secrets, incidents and ICT outages at least 80%', () => {
    const missed = security.filter((entry) => !found(security).includes(entry)).map((entry) => entry.text)
    expect(found(security).length / security.length).toBeGreaterThanOrEqual(0.8)
    expect(missed).toEqual([])
  })

  test('ordinary business phrases raise nothing', () => {
    expect(adel_detect_run(ordinary).map((hit) => `${hit.span_id} ${hit.detector_id}`)).toEqual([])
  })
})

describe('adel_detect_run', () => {
  test('the preview never holds the value', () => {
    const hits = adel_detect_run([
      { span_id: 'a', text: 'Card 4111 1111 1111 1111, mail karim@example.com, phone 0612345678, IBAN DE89 3704 0044 0532 0130 00' },
    ])
    expect(hits.map((hit) => hit.detector_id).sort()).toEqual(['card', 'email', 'iban', 'phone'])
    for (const hit of hits) {
      expect(hit.preview).not.toMatch(/\d{5,}|karim|1111 1111/)
    }
    expect(hits.find((hit) => hit.detector_id === 'card')!.preview).toBe('card •••• 1111')
  })

  test('offsets point at the value in the phrase', () => {
    const text = 'Send it to DE89 3704 0044 0532 0130 00 please'
    const [hit] = adel_detect_run([{ span_id: 'a', text }], ['iban'])
    expect(text.slice(hit!.start, hit!.end)).toBe('DE89 3704 0044 0532 0130 00')
  })

  test('a secret is masked, and its offsets point at the value only', () => {
    const text = 'The admin password is Rabat2026! for now'
    const [hit] = adel_detect_run([{ span_id: 'a', text, language: 'en-US' }], ['secret'])
    expect(hit!.preview).toBe('[secret]')
    expect(text.slice(hit!.start, hit!.end)).toBe('Rabat2026')
  })

  test('a card number is not also a phone number', () => {
    const hits = adel_detect_run([{ span_id: 'a', text: '4111 1111 1111 1111' }])
    expect(hits.map((hit) => hit.detector_id)).toEqual(['card'])
  })

  test('only the asked detectors run, and every word is kept so every one is masked', () => {
    const span = { span_id: 'a', text: 'cancer, cancer and diabetes', language: 'en-US' }
    expect(adel_detect_run([span], ['email'])).toEqual([])
    const hits = adel_detect_run([span])
    expect(hits.map((hit) => hit.detector_id)).toEqual(['health_terms_en', 'health_terms_en', 'health_terms_en'])
    expect(hits.map((hit) => span.text.slice(hit.start, hit.end))).toEqual(['cancer', 'cancer', 'diabetes'])
  })

  test('Arabic words match with و, ب and ال in front, and with other hamza spellings', () => {
    const run = (text: string) => adel_detect_run([{ span_id: 'a', text, language: 'ar-MA' }]).map((hit) => hit.detector_id)
    expect(run('مات بالسرطان')).toEqual(['health_terms_ar'])
    expect(run('عندو الاعاقة')).toEqual(['health_terms_ar'])
    expect(run('مرضى كثار')).toEqual([]) // مرضى is a different word than مرض
  })

  test('mixed Darija and French: Arabic lists run on every phrase, French lists on Arabic phrases', () => {
    const run = (text: string, language: string) => adel_detect_run([{ span_id: 'a', text, language }]).map((hit) => hit.detector_id)
    expect(run('Karim est مريض cette semaine', 'fr-FR')).toEqual(['health_terms_ar'])
    expect(run('صاحبي عندو cancer وما جاش', 'ar-MA')).toEqual(['health_terms_fr'])
    expect(run('السيستيم طايح depuis ce matin', 'fr-FR')).toEqual(['ict_disruption_ar'])
    // English lists still stay on English phrases: the French "prescription" is a time limit.
    expect(run('La prescription est acquise', 'fr-FR')).toEqual([])
  })

  test('a person diagnosed is a hit, a bug diagnosed is not', () => {
    const run = (text: string, language: string) => adel_detect_run([{ span_id: 'a', text, language }]).map((hit) => hit.detector_id)
    expect(run('She was diagnosed in March', 'en-US')).toEqual(['health_terms_en'])
    expect(run('Elle a été diagnostiquée en mars', 'fr-FR')).toEqual(['health_terms_fr'])
    expect(run('He had surgery on Monday', 'en-US')).toEqual(['health_terms_en'])
    expect(run('The admin account was compromised', 'en-US')).toEqual(['security_incident_en'])
  })

  test('a phrase without a known language runs every word list', () => {
    expect(adel_detect_run([{ span_id: 'a', text: 'Il est en arrêt maladie' }]).map((hit) => hit.detector_id)).toEqual(['health_terms_fr'])
  })
})

describe('adel_terms_run (book §12: the pack words are the pilot detectors)', () => {
  const clause = { detectors: [], severity: 'watch' as const, host_line: 'x', participant_visible: false as const }
  const packs = [
    {
      pack_id: 'pack.gdpr',
      pack_version: '1.0.0-test',
      forbids_sentiment: true,
      clauses: [
        { ...clause, clause_id: 'gdpr.identifier.1', terms: ["carte d'identité", 'numéro de sécurité sociale', 'passport number'] },
        { ...clause, clause_id: 'gdpr.secret.1', terms: ['mot de passe', 'password is', 'api key'] },
      ],
    },
  ]
  const run = (text: string) => adel_terms_run([{ span_id: 'a', text }], packs).map((hit) => hit.detector_id)

  test('case, accents, curly apostrophes, spacing and a plural s do not hide a term', () => {
    expect(run('Montre ta CARTE D’IDENTITE stp')).toEqual(['term.gdpr.identifier.1'])
    expect(run('le numero de securite  sociale')).toEqual(['term.gdpr.identifier.1'])
    expect(run('Rotate the API keys tonight')).toEqual(['term.gdpr.secret.1'])
    expect(run('Mot de passe oublié, and the password is on the wiki')).toEqual(['term.gdpr.secret.1', 'term.gdpr.secret.1'])
  })

  test('only whole words', () => {
    expect(run('a rapid keyboard and a passport numbering scheme')).toEqual([])
    expect(run('The budget review is next on the agenda')).toEqual([])
  })

  test('the rest of the sentence is masked with the term, not the next sentence', () => {
    const text = 'The password is hunter for now. Next item.'
    const [hit] = adel_terms_run([{ span_id: 'a', text }], packs)
    expect(text.slice(hit!.start, hit!.end)).toBe('The password is hunter for now'.slice(4))
    expect(hit!.preview).toBe('password is […]')
    const [alone] = adel_terms_run([{ span_id: 'a', text: 'mot de passe' }], packs)
    expect(alone!.preview).toBe('mot de passe')
  })
})
