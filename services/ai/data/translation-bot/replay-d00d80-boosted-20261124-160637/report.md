# Translation bot test: 2026-11-24 16:08

2 sentences spoken by bots in fr-FR, en-US, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: PASS**

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| fr-FR | 1 | 1 | 21% |
| en-US | 1 | 1 | 0% |
| ar-SA | 0 | 0 | – |

## Translation (what each listener read)

Mean chrF over all directions: **50.2** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| fr-FR→en-US | 1 | 1 | 63.5 | 16.8 | 0 | 0 | 1.41 s / 1.41 s |
| fr-FR→ar-SA | 1 | 1 | 40.4 | 8.4 | 0 | 0 | 1.42 s / 1.42 s |
| en-US→fr-FR | 1 | 1 | 58.7 | 24.0 | 0 | 0 | 1.26 s / 1.26 s |
| en-US→ar-SA | 1 | 1 | 38.0 | 4.0 | 0 | 0 | 1.26 s / 1.26 s |

## Every sentence

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, comité olympique des Etats-Unis, selon laquelle les intérêts de nos pays sont à l'aise. Merci à nos athlètes et de nos clubs, ainsi que de leur sport, pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs de l'organisation qu'à la révocation d'accréditation. — WER 21%
- **en-US:** We agree with the statement of the USOC, the United States Olympic Committee, that the interests of our countries are at ease. Thanks to our athletes and our clubs, as well as their sport, to be better served. This can be done by moving forward and making meaningful changes instead of organization than to the revocation of accreditation. — chrF 64, 1.4 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** ونحن نتفق مع بيان اللجنة الأوليمبية للولايات المتحدة بأن مصالح بلداننا في مأمن. وأشكر رياضيينا ونوادينا، وكذلك رياضة، من أجل خدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما وإجراء تغييرات ذات مغزى. 1 - المادة 10 — chrF 40, 1.4 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### en-US · FLEURS 1972
- **Said:** Many people don't think about them as dinosaurs because they have feathers and can fly.
- **Heard:** Many people don't think about them as dinosaurs because they have feathers and can fly. — WER 0%
- **fr-FR:** Beaucoup de gens ne pensent pas à eux comme des dinosaures parce qu'ils ont des plumes et peuvent voler. — chrF 59, 1.3 s
  - reference: Peu de gens les considèrent comme des dinosaures étant donne qu'ils ont des ailes et peuvent voler.
- **ar-SA:** الكثير من الناس لا يفكرون فيهم كديناصورات لأنهم يملكون ريشاً ويستطيعون الطيران — chrF 38, 1.3 s
  - reference: لا يفكر العديد فيها باعتبارها ديناصورات لأن لديها ريشًا ويمكنها الطيران.
