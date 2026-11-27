# Translation bot test: 2026-11-20 15:16

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: ar-SA→en-US: 1 translation(s) never arrived; ar-SA→fr-FR: 1 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 7% |
| fr-FR | 2 | 2 | 4% |
| ar-SA | 2 | 2 | 35% |

## Translation (what each listener read)

Mean chrF over all directions: **54.7** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 63.0 | 41.6 | 0 | 0 | 1.07 s / 1.75 s |
| en-US→ar-SA | 2 | 2 | 41.3 | 12.0 | 0 | 0 | 1.07 s / 1.75 s |
| fr-FR→en-US | 2 | 2 | 66.9 | 23.7 | 0 | 0 | 1.33 s / 1.39 s |
| fr-FR→ar-SA | 2 | 2 | 51.2 | 15.3 | 0 | 0 | 1.33 s / 1.39 s |
| ar-SA→en-US | 2 | 1 | 52.5 | 14.3 | 0 | 0 | 1.52 s / 1.52 s |
| ar-SA→fr-FR | 2 | 1 | 53.2 | 21.7 | 0 | 0 | 83.49 s / 83.49 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** However, Due to the slow communication channels, styles in the west could lag behind by 25 to 30 years. — WER 5%
- **fr-FR:** Cependant, en raison de la lenteur des canaux de communication, les styles de l'Ouest pourraient être en retard de 25 à 30 ans. — chrF 66, 1.8 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** ومع ذلك، وبسبب بطء قنوات الاتصال، يمكن أن تتخلف الأساليب في الغرب عن 25 إلى 30 عاما. — chrF 33, 1.8 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, Comité Olympique des Etats-Unis, selon laquelle les intérêts de nos athlètes... ...et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Qu'est la révocation d'accréditation ? — WER 3%
- **en-US:** We agree with the statement by the USOC, the United States Olympic Committee, that the interests of our athletes... ...and our clubs, as well as their sport, could be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is revocation of accreditation? — chrF 66, 1.3 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** نحن نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح رياضيينا... ... ونوادينا، وكذلك رياضة أطفالنا، يمكن أن تحظى بخدمة أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 51, 1.3 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة — WER 33%
- **en-US:** (nothing arrived)
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** Le 10, une tempête tropicale se forme dans l'océan Atlantique, qui est le nom de la saison des ouragans de l'Atlantique. — chrF 53, 83.5 s
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter. Even in the middle of a sentence. — WER 10%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule. Même au milieu d'une phrase. — chrF 60, 0.4 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير. حتى في منتصف الجملة — chrF 50, 0.4 s
  - reference: جميع الأسماء، بالإضافة إلى كلمة Sie بالنسبة لك، تبدأ دائماً بحرف كبير، حتى في منتصف الجملة.

### fr-FR · FLEURS 1857
- **Said:** Il a ajouté qu’« on ne devrait cependant pas leur demander d’assumer des obligations qui dépassent leur stade de développement, leur responsabilité et leurs capacités. »
- **Heard:** Il a ajouté qu'on ne devrait cependant pas leur demander d'assumer des obligations qui dépassent leur stade de développement de responsabilité. et leurs capacités. — WER 4%
- **en-US:** He added that they should not, however, be required to assume obligations beyond their stage of responsibility development. and their capabilities. — chrF 68, 1.4 s
  - reference: He added that "they should not, however, be asked to take on obligations that go beyond their development stage, responsibility and capabilities."
- **ar-SA:** وأضاف أنه لا ينبغي مع ذلك أن يُطلب منها أن تتحمل التزامات تتجاوز مرحلة تطور مسؤوليتها. 10 - دعم العمليات العسكرية وبناء القدرات. — chrF 52, 1.4 s
  - reference: وأضاف أنه "مع ذلك، لا ينبغي أن يُجبروا على تحمل التزامات تتجاوز مرحلة نموهم، ومسؤوليتهم وقدراتهم."

### ar-SA · FLEURS 1730
- **Said:** تغادر الحافلات المحطة الداخلية بين المناطق (عبر النهر) في خلال اليوم على الرغم من أن معظمها وخاصة المتجهة منها إلى الشرق وجاكار/بومثانج تغادر بين 06:30 و 07:30.
- **Heard:** يغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من من أن معظمها وخاصة المتجه منها إلى الشرق وجاكارا بومثانج تغادر — WER 37%
- **en-US:** On the 10th, a storm formed in the Atlantic Ocean, named the Atlantic hurricane season storm. The inland inter-regional buses depart across the river during the day, although most, especially those heading east and Jakara Bumthang, depart at night. — chrF 52, 1.5 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** (nothing arrived)
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
