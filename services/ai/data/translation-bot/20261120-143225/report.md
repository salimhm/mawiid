# Translation bot test: 2026-11-20 14:36

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: fr-FR: 1 sentence(s) without transcript; fr-FR→en-US: 1 translation(s) never arrived; fr-FR→ar-SA: 1 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 10% |
| fr-FR | 2 | 1 | 5% |
| ar-SA | 2 | 2 | 25% |

## Translation (what each listener read)

Mean chrF over all directions: **54.6** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 69.4 | 47.8 | 0 | 0 | 1.82 s / 2.27 s |
| en-US→ar-SA | 2 | 2 | 44.0 | 14.0 | 0 | 0 | 1.82 s / 2.27 s |
| fr-FR→en-US | 2 | 1 | 69.6 | 27.1 | 0 | 0 | 1.61 s / 1.61 s |
| fr-FR→ar-SA | 2 | 1 | 48.4 | 17.7 | 0 | 0 | 1.61 s / 1.61 s |
| ar-SA→en-US | 2 | 2 | 55.6 | 16.8 | 0 | 0 | 1.28 s / 1.94 s |
| ar-SA→fr-FR | 2 | 2 | 40.8 | 8.8 | 0 | 0 | 1.28 s / 1.94 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** However, Due to the slow communication channels styles in the West could lag behind by 25 to 30 years. — WER 5%
- **fr-FR:** Cependant, en raison de la lenteur des canaux de communication, les styles en Occident pourraient accuser un retard de 25 à 30 ans. — chrF 77, 2.3 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** غير أنه نظراً لبطء قنوات الاتصال، فإن أساليب التواصل في الغرب قد تتخلف عن الركب بفترة تتراوح بين 25 و30 عاماً. — chrF 38, 2.3 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, comité olympique des Etats-Unis, selon laquelle les intérêts... ...de nos athlètes et de nos clubs, ainsi que de leur sport, pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Qu'est la révocation d'accréditation ? — WER 5%
- **en-US:** We agree with the statement by the USOC, the United States Olympic Committee, that the interests of... ...our athletes and clubs, and their sport, to be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is revocation of accreditation? — chrF 70, 1.6 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** نحن نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح... ... رياضيينا ونوادينا، وكذلك رياضة رياضيينا، من أجل خدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 48, 1.6 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة شبه الاستوائية جري. — WER 20%
- **en-US:** On the 10th, a named storm for the Atlantic hurricane season formed in the Atlantic Ocean, subtropical storm Jerry. — chrF 68, 1.9 s
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** Le 10, une tempête tropicale nommée pour la saison cyclonique de l'Atlantique se forme dans l'océan Atlantique. — chrF 44, 1.9 s
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter even the middle of a sentence. — WER 14%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule même au milieu d'une phrase. — chrF 61, 1.4 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير حتى في منتصف الجملة. — chrF 51, 1.4 s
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
- **Heard:** تغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من أن معظمها وخاصة المتجه منها الى الشرق تغادر بين — WER 30%
- **en-US:** Inter-regional buses from the terminal depart across the river during the day, although Most, especially those heading east, leave between — chrF 47, 0.6 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** Les bus de la gare intérieure partent entre les régions de l'autre côté de la rivière pendant la journée, bien que La plupart, en particulier vers l'est, partent entre — chrF 39, 0.6 s
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
