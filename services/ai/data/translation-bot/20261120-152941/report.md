# Translation bot test: 2026-11-20 15:34

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: en-US: 1 sentence(s) without transcript; fr-FR: 1 sentence(s) without transcript; ar-SA: 2 sentence(s) without transcript; en-US→fr-FR: 1 translation(s) never arrived; en-US→ar-SA: 1 translation(s) never arrived; en-US→ar-SA: chrF 33.0 < 35; fr-FR→en-US: 1 translation(s) never arrived; fr-FR→ar-SA: 1 translation(s) never arrived; ar-SA→en-US: 2 translation(s) never arrived; ar-SA→fr-FR: 2 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 1 | 5% |
| fr-FR | 2 | 1 | 6% |
| ar-SA | 2 | 0 | – |

## Translation (what each listener read)

Mean chrF over all directions: **52.6** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 1 | 62.4 | 40.2 | 0 | 0 | 1.86 s / 1.86 s |
| en-US→ar-SA | 2 | 1 | 33.0 | 5.4 | 0 | 0 | 1.87 s / 1.87 s |
| fr-FR→en-US | 2 | 1 | 65.1 | 17.3 | 0 | 0 | 1.37 s / 1.37 s |
| fr-FR→ar-SA | 2 | 1 | 49.8 | 15.4 | 0 | 0 | 1.37 s / 1.37 s |
| ar-SA→en-US | 2 | 0 | 0.0 | 0.0 | 0 | 0 | None s / None s |
| ar-SA→fr-FR | 2 | 0 | 0.0 | 0.0 | 0 | 0 | None s / None s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** However, Due to the slow communication channels styles in the West could lag behind by 25 to 30 years. — WER 5%
- **fr-FR:** Cependant, en raison des canaux de communication lents Les styles occidentaux pourraient avoir un retard de 25 à 30 ans. — chrF 62, 1.9 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** غير أنه نظرا لبطء قنوات الاتصال ويمكن أن تتخلف أساليب التدريس في الغرب عن الركب بفترة تتراوح بين 25 و30 عاماً. — chrF 33, 1.9 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USDOC, comité olympique des Etats-Unis, selon laquelle les intérêts de nos... ...athlètes et de nos clubs, ainsi que de leur sport, pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Qu'est la révocation d'accréditation ? — WER 6%
- **en-US:** We agree with the statement by the USDOC, the United States Olympic Committee, that the interests of our... ...athletes and our clubs, as well as their sport, to be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is revocation of accreditation? — chrF 65, 1.4 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** نحن نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالحنا... ... الرياضيين ونوادينا، وكذلك رياضة رياضيينا، من أجل خدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 50, 1.4 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** (nothing)
- **en-US:** (nothing arrived)
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** (nothing arrived)
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** (nothing)
- **fr-FR:** (nothing arrived)
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** (nothing arrived)
  - reference: جميع الأسماء، بالإضافة إلى كلمة Sie بالنسبة لك، تبدأ دائماً بحرف كبير، حتى في منتصف الجملة.

### fr-FR · FLEURS 1857
- **Said:** Il a ajouté qu’« on ne devrait cependant pas leur demander d’assumer des obligations qui dépassent leur stade de développement, leur responsabilité et leurs capacités. »
- **Heard:** (nothing)
- **en-US:** (nothing arrived)
  - reference: He added that "they should not, however, be asked to take on obligations that go beyond their development stage, responsibility and capabilities."
- **ar-SA:** (nothing arrived)
  - reference: وأضاف أنه "مع ذلك، لا ينبغي أن يُجبروا على تحمل التزامات تتجاوز مرحلة نموهم، ومسؤوليتهم وقدراتهم."

### ar-SA · FLEURS 1730
- **Said:** تغادر الحافلات المحطة الداخلية بين المناطق (عبر النهر) في خلال اليوم على الرغم من أن معظمها وخاصة المتجهة منها إلى الشرق وجاكار/بومثانج تغادر بين 06:30 و 07:30.
- **Heard:** (nothing)
- **en-US:** (nothing arrived)
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** (nothing arrived)
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
