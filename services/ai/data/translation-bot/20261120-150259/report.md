# Translation bot test: 2026-11-20 15:06

6 sentences spoken by bots in en-US, fr-FR, ar-SA, read by one listener bot per language, through the real LiveKit server and AI worker. Scored against the FLEURS human references.

**Result: FAIL**: fr-FR: 1 sentence(s) without transcript; fr-FR→en-US: 1 translation(s) never arrived; fr-FR→ar-SA: 1 translation(s) never arrived

## Speech-to-text (what the worker heard)

| Spoken language | Sentences | Transcribed | WER (lower is better) |
|---|---|---|---|
| en-US | 2 | 2 | 7% |
| fr-FR | 2 | 1 | 3% |
| ar-SA | 2 | 2 | 23% |

## Translation (what each listener read)

Mean chrF over all directions: **53.5** (text-only reference on these sentences: 54).

| Direction | Sentences | Delivered | chrF | BLEU | Wrong language | Untranslated | Delay p50 / max |
|---|---|---|---|---|---|---|---|
| en-US→fr-FR | 2 | 2 | 63.3 | 31.3 | 0 | 0 | 1.33 s / 1.85 s |
| en-US→ar-SA | 2 | 2 | 38.3 | 7.8 | 0 | 0 | 1.33 s / 1.85 s |
| fr-FR→en-US | 2 | 1 | 68.2 | 23.1 | 0 | 0 | 1.35 s / 1.35 s |
| fr-FR→ar-SA | 2 | 1 | 48.2 | 17.3 | 0 | 0 | 1.35 s / 1.35 s |
| ar-SA→en-US | 2 | 2 | 60.5 | 23.7 | 0 | 0 | 2.29 s / 3.44 s |
| ar-SA→fr-FR | 2 | 2 | 42.5 | 9.1 | 0 | 0 | 2.29 s / 3.44 s |

## Every sentence

### en-US · FLEURS 1904
- **Said:** However, due to the slow communication channels, styles in the west could lag behind by 25 to 30 year.
- **Heard:** However... Due to the slow communication channels... styles in the West could lag behind by 25 to 30 years. — WER 5%
- **fr-FR:** Cependant,... En raison de la lenteur des canaux de communication... Les styles occidentaux pourraient avoir un retard de 25 à 30 ans. — chrF 66, 1.9 s
  - reference: Cependant, en raison de la lenteur des moyens de communication, les modes occidentales pouvaient accuser un retard de 25 à 30 ans.
- **ar-SA:** ...على أية حال بسبب بطء قنوات الاتصال... ويمكن أن تتخلف أساليب التدريس في الغرب عن الركب بفترة تتراوح بين 25 و30 عاماً. — chrF 28, 1.9 s
  - reference: وعلى الرغم من ذلك، فنظرا لبطء قنوات التواصل، قد تتأخر الأنماط في الغرب قدر ما يقارب 25 إلى 30 سنة.

### fr-FR · FLEURS 1690
- **Said:** Nous sommes d'accord avec la déclaration de l'USOC (Comité olympique des États-Unis) selon laquelle les intérêts de nos athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation, qu'à la révocation d'accréditation.
- **Heard:** Nous sommes d'accord avec la déclaration de l'USOC, Comité Olympique des États-Unis, selon laquelle les intérêts de nos... ...athlètes et de nos clubs, ainsi que de leur sport, pourraient être mieux servis. Cela peut être fait en allant de l'avant et en procédant plutôt à des changements significatifs au sein de notre organisation. Quelle est la révocation d'accréditation ? — WER 3%
- **en-US:** We agree with the statement by the USOC, the United States Olympic Committee, that the interests of our... ...athletes and our clubs, and their sport, could be better served. This can be done by moving forward and making meaningful changes within our organization instead. What is the revocation of accreditation? — chrF 68, 1.4 s
  - reference: We agree with the USOC's statement that the interests of our athletes and clubs, and their sport, may be better served by moving forward with meaningful change within our organization, rather than decertification.
- **ar-SA:** نحن نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح رياضيينا... ... يمكن خدمة رياضيينا ونوادينا ورياضة رياضيينا على نحو أفضل. ويمكن تحقيق ذلك بالمضي قدما، وبدلا من ذلك، بإجراء تغييرات كبيرة داخل منظمتنا. ما هو سحب الاعتماد؟ — chrF 48, 1.4 s
  - reference: نتفق مع بيان اللجنة الأولمبية الأمريكية بأن مصالح الرياضيين والأندية، ورياضتهم، يمكن أن تُلبى بشكل أفضل من خلال المضي قدمًا في تغيير ذي مغزى داخل مؤسستنا، بدلًا من سحب التراخيص.

### ar-SA · FLEURS 1993
- **Said:** تشكلت في المحيط الأطلسي اليوم عاشر عاصفة مُسماة لموسم الأعاصير الأطلسية، العاصفة شبه الاستوائية جيري.
- **Heard:** تشكلت في المحيط الأطلسي اليوم عشر عاصفة مسمى لموسم الأعاصير الأطلسية العاصفة وصفها شبه الاستوائية جيري — WER 20%
- **en-US:** On the 11th, a named storm formed in the Atlantic Ocean, the Atlantic hurricane season, described as subtropical Jerry. — chrF 65, 3.4 s
  - reference: The tenth named storm of the Atlantic Hurricane season, Subtropical Storm Jerry, formed in the Atlantic Ocean today.
- **fr-FR:** Le 10 octobre, une tempête tropicale se forme dans l'océan Atlantique, qui est nommée tempête tropicale Irma. — chrF 41, 3.4 s
  - reference: La tempête subtropicale Jerry, 10ème tempête de la saison des ouragans à porter un nom, est apparue ce jour dans l'océan Atlantique.

### en-US · FLEURS 1675
- **Said:** All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.
- **Heard:** All nouns alongside the world say for you always begin with a capital letter. Even in the middle of a sentence. — WER 10%
- **fr-FR:** Tous les noms à côté du monde disent pour vous commencent toujours par une lettre majuscule. Même au milieu d'une phrase. — chrF 60, 0.8 s
  - reference: Tous les noms, suivis du mot Sie qui signifie vous, commencent toujours par une majuscule, même au milieu d’une phrase.
- **ar-SA:** جميع الأسماء إلى جانب العالم تقول لك دائما تبدأ بحرف كبير. حتى في منتصف الجملة — chrF 50, 0.8 s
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
- **Heard:** تغادر حافلات المحطة الداخلية بين المناطق عبر النهر في خلال اليوم على الرغم من أن معظمها وخاصة المتجه منها إلى الشرق وجاكارا بومثانج تغادر بين — WER 27%
- **en-US:** The inner station buses depart between the districts across the river during the day, although most, especially those to the east and Jakar Buomthang, depart between the districts. — chrF 58, 1.1 s
  - reference: Buses depart the inter-district bus station (across the river) throughout the day, though most, especially those heading to the east and Jakar/Bumthang leave between 06:30 and 07:30.
- **fr-FR:** Les bus de la station intérieure partent entre les régions à travers la rivière pendant la journée, bien que la plupart, en particulier ceux qui vont à l'est et à Jakarra Bumthang, partent entre — chrF 43, 1.1 s
  - reference: Les bus partent de la gare routière interdistricts (située sur l'autre rive) tout au long de la journée, mais la plupart, tout particulièrement ceux qui desservent l'est et Jakar/Bumthang, partent entre 6 h 30 et 7 h 30 du matin.
