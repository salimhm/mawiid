# Translation bot test: 2026-11-20 14:22

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: fr-FR: 1 sentence(s) without transcript; fr-FR→en-US: 1 translation(s) never arrived; fr-FR→ar-SA: 1 translation(s) never arrived; fr-FR→ar-SA: chrF 29.7 < 35; ar-SA→en-US: 1 translation(s) never arrived; ar-SA→fr-FR: 1 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 10% |
| fr-FR | 2 | 1 | 38% |
| ar-SA | 2 | 2 | 32% |

## Translation (what each listener read)

Mean chrF over all directions: **46.2** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 61.6 | 35.0 | 0 | 0 | 1.3 s / 1.94 s |
| en-US→ar-SA | 2 | 2 | 43.1 | 10.4 | 0 | 0 | 1.3 s / 1.94 s |
| fr-FR→en-US | 2 | 1 | 53.3 | 12.3 | 0 | 0 | 1.61 s / 1.61 s |
| fr-FR→ar-SA | 2 | 1 | 29.7 | 1.8 | 0 | 0 | 1.61 s / 1.61 s |
| ar-SA→en-US | 2 | 1 | 50.4 | 12.3 | 0 | 0 | 2.63 s / 2.63 s |
| ar-SA→fr-FR | 2 | 1 | 39.3 | 6.3 | 0 | 0 | 2.63 s / 2.63 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** Due to the slow communication channels styles in the West could lag behind by 25 to 30 years. — WER 10%
- **fr-FR:** En raison de la lenteur des canaux de communication, les styles en Occident pouvaient être en retard de 25 à 30 ans. — chrF 63, 1.9 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** ونظرا لبطء قنوات الاتصال، فإن أساليب الحياة في الغرب قد تتخلف عن الركب بما يتراوح بين 25 و 30 عاما. — chrF 37, 1.9 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** athlètes et de nos clubs ainsi que de leur sport pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Quelle est la révocation d'accréditation ? — WER 38%
- **en-US:** athletes and our clubs and their sport to be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is the revocation of accreditation? — chrF 53, 1.6 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** لقد حان الوقت لكي نستمع إلى أصوات الرياضيين ونوادينا ورياضة الرياضيين لدينا. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 30, 1.6 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة — WER 33%
- **en-US:** (nothing arrived)
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** (nothing arrived)
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter. Even in the middle of a sentence. — WER 10%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule. Même au milieu d'une phrase. — chrF 60, 0.7 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير. حتى في منتصف الجملة — chrF 50, 0.7 s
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
- **Heard:** تغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من أن أن معظمها وخاصة المتجه منها إلى الشرق وجاكارا بومثانك تغادر بين 36 و 37 — WER 30%
- **en-US:** The 10th Atlantic hurricane season storm, the Storm, formed in the Atlantic Ocean. The inland inter-regional buses cross the river during the day, although most, especially those heading east and to Jakar and Phuket, leave between 10:00 and 11:00. 36 and 37 — chrF 50, 2.6 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** Une tempête nommée pour la saison des ouragans de l'Atlantique s'est formée dans l'océan Atlantique le 11. Les bus de la station intérieure partent entre les régions à travers le fleuve pendant la journée, bien que la plupart d'entre eux, en particulier ceux qui vont à l'est et à Jakarra Poomthanak, partent entre 36 et 37 — chrF 39, 2.6 s
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
