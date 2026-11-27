# Translation bot test: 2026-11-24 12:28

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: PASS**

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 10% |
| fr-FR | 2 | 2 | 20% |
| ar-SA | 2 | 2 | 30% |

## Translation (what each listener read)

Mean chrF over all directions: **48.2** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 60.8 | 33.1 | 0 | 0 | 1.06 s / 1.68 s |
| en-US→ar-SA | 2 | 2 | 38.2 | 9.3 | 0 | 0 | 1.06 s / 1.68 s |
| fr-FR→en-US | 2 | 2 | 62.4 | 25.5 | 0 | 0 | 0.7 s / 1.43 s |
| fr-FR→ar-SA | 2 | 2 | 44.3 | 9.3 | 0 | 0 | 0.7 s / 1.43 s |
| ar-SA→en-US | 2 | 2 | 43.7 | 15.3 | 0 | 0 | 2.3 s / 2.58 s |
| ar-SA→fr-FR | 2 | 2 | 39.9 | 8.8 | 0 | 0 | 2.3 s / 2.58 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** Due to the slow communication channels styles in the West could lag behind by 25 to 30 years. — WER 10%
- **fr-FR:** En raison de la lenteur des canaux de communication Les styles occidentaux pourraient avoir un retard de 25 à 30 ans. — chrF 62, 1.7 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** بسبب بطء قنوات الاتصال ويمكن أن تتخلف أساليب التدريس في الغرب عن الركب بفترة تتراوح بين 25 و30 عاماً. — chrF 28, 1.7 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter. Even in the middle of a sentence. — WER 10%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule. Même au milieu d'une phrase. — chrF 60, 0.5 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير. حتى في منتصف الجملة — chrF 50, 0.5 s
  - reference: جميع الأسماء، بالإضافة إلى كلمة Sie بالنسبة لك، تبدأ دائماً بحرف كبير، حتى في منتصف الجملة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, comité olympique des Etats-Unis, selon laquelle les intérêts de nos pays sont à l'aise. Merci à nos athlètes et de nos clubs, ainsi que de leur sport, pour être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs de l'organisation qu'à la révocation d'accréditation. — WER 21%
- **en-US:** We agree with the statement of the USOC, the United States Olympic Committee, that the interests of our countries are at ease. Thanks to our athletes and our clubs, as well as their sport, to be better served. This can be done by moving forward and making meaningful changes instead of organization than to the revocation of accreditation. — chrF 64, 1.4 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** ونحن نتفق مع بيان اللجنة الأوليمبية للولايات المتحدة بأن مصالح بلداننا في مأمن. وأشكر رياضيينا ونوادينا، وكذلك رياضة، من أجل خدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما وإجراء تغييرات ذات مغزى. 1 - المادة 10 — chrF 40, 1.4 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### fr-FR · FLEURS 1857
- **Said:** Il a ajouté qu’« on ne devrait cependant pas leur demander d’assumer des obligations qui dépassent leur stade de développement, leur responsabilité et leurs capacités. »
- **Heard:** Il a ajouté qu'on ne devrait cependant pas leur demander d'assumer des obligations qui dépassent leur stade de développement. — WER 19%
- **en-US:** He added that they should not, however, be asked to assume obligations that are beyond their stage of development. — chrF 61, -0.0 s
  - reference: He added that "they should not, however, be asked to take on obligations that go beyond their development stage, responsibility and capabilities."
- **ar-SA:** وأضاف أنه لا ينبغي مع ذلك أن يُطلب منها أن تتحمل التزامات تتجاوز مرحلة نموها. — chrF 52, -0.0 s
  - reference: وأضاف أنه "مع ذلك، لا ينبغي أن يُجبروا على تحمل التزامات تتجاوز مرحلة نموهم، ومسؤوليتهم وقدراتهم."

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة — WER 33%
- **en-US:** On the 10th, a named storm formed in the Atlantic Ocean. — chrF 37, 2.0 s
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** Le 10 , une tempête nommée pour la saison des ouragans de l'Atlantique se forma dans l'Atlantique . — chrF 41, 2.0 s
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### ar-SA · FLEURS 1730
- **Said:** تغادر الحافلات المحطة الداخلية بين المناطق (عبر النهر) في خلال اليوم على الرغم من أن معظمها وخاصة المتجهة منها إلى الشرق وجاكار/بومثانج تغادر بين 06:30 و 07:30.
- **Heard:** تغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من أن معظمها وخاصة المتجه منها الى الشرق تغادر بين 36 و 37 — WER 27%
- **en-US:** Inter-regional buses from the terminal depart across the river during the day, although Most, especially those heading east, leave between 36 and 37 — chrF 48, 2.6 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** Les bus de la gare intérieure partent entre les régions de l'autre côté de la rivière pendant la journée, bien que La plupart, en particulier vers l'est, partent entre 36 et 37 — chrF 39, 2.6 s
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
