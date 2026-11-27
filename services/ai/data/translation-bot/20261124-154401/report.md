# Translation bot test: 2026-11-24 15:45

2 sentences spoken by bots in fr-FR, en-US, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: en-US: 1 sentence(s) without transcript; fr-FR→ar-SA: chrF 30.1 < 35; en-US→fr-FR: 1 translation(s) never arrived; en-US→ar-SA: 1 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| fr-FR | 1 | 1 | 35% |
| en-US | 1 | 0 | – |
| ar-SA | 0 | 0 | – |

## Translation (what each listener read)

Mean chrF over all directions: **43.4** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| fr-FR→en-US | 1 | 1 | 56.7 | 21.5 | 0 | 0 | 1.34 s / 1.34 s |
| fr-FR→ar-SA | 1 | 1 | 30.1 | 1.8 | 0 | 0 | 1.33 s / 1.33 s |
| en-US→fr-FR | 1 | 0 | 0.0 | 0.0 | 0 | 0 | None s / None s |
| en-US→ar-SA | 1 | 0 | 0.0 | 0.0 | 0 | 0 | None s / None s |

## Every sentence

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** de nos athlètes et de nos clubs ainsi que de leur sport pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Quelle est la révocation d'accréditation ? — WER 35%
- **en-US:** of our athletes and clubs and their sport to be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is the revocation of accreditation? — chrF 57, 1.3 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** لقد حان الوقت لكي نستفيد من رياضيينا ونوادينا ورياضياتهم لخدمة مصالحنا على نحو أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 30, 1.3 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### en-US · FLEURS 1972
- **Said:** Many people don't think about them as dinosaurs because they have feathers and can fly.
- **Heard:** (nothing)
- **fr-FR:** (nothing arrived)
  - reference: Peu de gens les considèrent comme des dinosaures étant donne qu'ils ont des ailes et peuvent voler.
- **ar-SA:** (nothing arrived)
  - reference: لا يفكر العديد فيها باعتبارها ديناصورات لأن لديها ريشًا ويمكنها الطيران.
