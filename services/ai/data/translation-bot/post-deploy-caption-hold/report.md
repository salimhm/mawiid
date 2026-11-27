# Translation bot test: 2026-11-20 15:22

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: PASS**

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 7% |
| fr-FR | 2 | 2 | 2% |
| ar-SA | 2 | 2 | 20% |

## Translation (what each listener read)

Mean chrF over all directions: **52.7** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 64.3 | 38.1 | 0 | 0 | 1.13 s / 1.98 s |
| en-US→ar-SA | 2 | 2 | 41.0 | 11.8 | 0 | 0 | 1.12 s / 1.98 s |
| fr-FR→en-US | 2 | 2 | 66.3 | 16.9 | 0 | 0 | 1.33 s / 1.38 s |
| fr-FR→ar-SA | 2 | 2 | 52.1 | 16.2 | 0 | 0 | 1.33 s / 1.38 s |
| ar-SA→en-US | 2 | 2 | 51.3 | 16.7 | 0 | 0 | 2.17 s / 3.1 s |
| ar-SA→fr-FR | 2 | 2 | 41.3 | 8.9 | 0 | 0 | 2.17 s / 3.1 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** However, Due to the slow communication channels. Styles in the West could lag behind by 25 to 30 years. — WER 5%
- **fr-FR:** Cependant, en raison de la lenteur des canaux de communication. Les styles en Occident pouvaient être en retard de 25 à 30 ans. — chrF 68, 2.0 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** ولكن، بسبب بطء قنوات الاتصال. ويمكن أن تتخلف الأساليب في الغرب عن ذلك بـ 25 إلى 30 عاما. — chrF 33, 2.0 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, Comité Olympique des Etats-Unis, selon laquelle les intérêts de nos... ...athlètes et de nos clubs, ainsi que de leur sport, pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Qu'est la révocation d'accréditation ? — WER 5%
- **en-US:** We agree with the statement by the USOC, the United States Olympic Committee, that the interests of our... ...athletes and our clubs, as well as their sport, to be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is revocation of accreditation? — chrF 66, 1.3 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** نحن نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح رياضيينا... ... الرياضيين ونوادينا، وكذلك رياضة رياضيينا، من أجل خدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 49, 1.3 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة شبه الاستوائية جيري — WER 13%
- **en-US:** On the 10th, a named storm formed in the Atlantic Ocean, the subtropical storm Gerry. — chrF 48, 3.1 s
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** Le 10, une tempête tropicale de la saison cyclonique de l'Atlantique se forme dans l'océan Atlantique. — chrF 44, 3.1 s
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter. Even in the middle of a sentence. — WER 10%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule. Même au milieu d'une phrase. — chrF 60, 0.3 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير. حتى في منتصف الجملة — chrF 50, 0.3 s
  - reference: جميع الأسماء، بالإضافة إلى كلمة Sie بالنسبة لك، تبدأ دائماً بحرف كبير، حتى في منتصف الجملة.

### fr-FR · FLEURS 1857
- **Said:** Il a ajouté qu’« on ne devrait cependant pas leur demander d’assumer des obligations qui dépassent leur stade de développement, leur responsabilité et leurs capacités. »
- **Heard:** Il a ajouté qu'on ne devrait cependant pas leur demander d'assumer des obligations qui dépassent leur stade de développement, leur responsabilité. et leurs capacités. — WER 0%
- **en-US:** He added that they should not be asked to assume obligations that are beyond their stage of development, their responsibility. and their capabilities. — chrF 67, 1.4 s
  - reference: He added that "they should not, however, be asked to take on obligations that go beyond their development stage, responsibility and capabilities."
- **ar-SA:** وأضاف أنه لا ينبغي أن يُطلب منها أن تتحمل التزامات تتجاوز مرحلة نموها ومسؤولياتها. 10 - دعم العمليات العسكرية وبناء القدرات. — chrF 57, 1.4 s
  - reference: وأضاف أنه "مع ذلك، لا ينبغي أن يُجبروا على تحمل التزامات تتجاوز مرحلة نموهم، ومسؤوليتهم وقدراتهم."

### ar-SA · FLEURS 1730
- **Said:** تغادر الحافلات المحطة الداخلية بين المناطق (عبر النهر) في خلال اليوم على الرغم من أن معظمها وخاصة المتجهة منها إلى الشرق وجاكار/بومثانج تغادر بين 06:30 و 07:30.
- **Heard:** تغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من أن معظمها وخاصة المتجه منها إلى الشرق وجاكارا بومثانج تغادر بين — WER 27%
- **en-US:** Inter-regional buses from the terminal depart across the river during the day, although Most of them, especially those heading east and Jakara Bumthang, leave between — chrF 53, 1.2 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** Les bus de la gare intérieure entre les régions traversent la rivière pendant la journée, bien que La plupart, en particulier ceux qui se dirigent vers l'est et Jakara Bumthang, — chrF 40, 1.2 s
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
