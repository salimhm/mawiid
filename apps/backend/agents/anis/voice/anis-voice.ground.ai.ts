// Facts the platform knows better than the model, applied after the Citation Check (guideline
// §7.1: "the model reads the Clerk's state instead of guessing coverage"; §5.1: people come from
// the roster). Seen with Qwen3: points only touched reported as covered ("we did not forget
// anything"), and people named as present from the transcript after they had left.
import { anis_question_language } from '@agents/constant/types'
import type { citation_answer } from '@ai/citation.ai'

export type voice_ground_meeting = {
  // private: the asker's own private agenda, labelled "your agenda" in the answer.
  agenda: { goal_id: string; title: string; critical: boolean; state: string; private?: true }[]
  people: { display_name: string; in_room: boolean | null }[]
}

// "Did we forget anything?", "what is left?", "have we covered everything?", "what are the
// goals?" (English, French, Darija in Latin or Arabic letters): the answer is the Clerk's state.
const coverage_question =
  /\b(forg[eo]t\w*|miss\w*|cover\w*|still open|done with|goals?|agenda|objecti\w*|ordre du jour|oubli\w*|couvert\w*|manqu\w*|nsina)\b|نسينا|الأهداف|جدول/i

// "Left" alone is about the agenda ("what is left?"), but not with a time word ("how many
// minutes are left?": the clock) or about a person ("who left?").
const left_question = /\b(left|remain\w*|rest(?:e|ent|ant\w*|er\w*)|ba9i|baqi)\b|بقى|باقي/i
const time_question = /\b(how long|time|minutes?|mins?|hours?|seconds?|temps|heures?|secondes?|lwe9t|lwa9t|lweqt|wa9t|d9i9a|d9aye9|dqiqa|dqayeq)\b|وقت|دقيق|دقائق|دقايق|ساعة/i
const person_left_question = /\bwho(?:'s|\s+has|\s+have|\s+just|\s+already)*\s+left\b/i

function is_coverage_question(question: string) {
  if (coverage_question.test(question)) return true
  return left_question.test(question) && !time_question.test(question) && !person_left_question.test(question)
}

// "Who is here?", "who is in the meeting?", "qui est là ?", "chkoun hna?".
const presence_question =
  /\bwho(?:'s| is| are)\s+(?:here|present|connected|online|in (?:the|this) (?:meeting|call|room))\b|\bqui (?:est|sont) (?:là|présents?|connectés?|dans (?:la|cette) (?:réunion|salle))|\bchkoun\b|شكون|من حاضر/i

// Questions the platform's own data answers (clock, people, brief, Anis itself), so an answer has
// no phrase to cite. Anything else about the meeting needs one.
const clock_question =
  /\bhow long\b|\bwhat time\b|\b(?:on|over) ?time\b|\b(?:are|running) (?:we )?late\b|\bquelle heure\b|\ben retard\b|\b(?:meeting|call)\b.*\b(?:start\w*|end\w*|finish\w*|over)\b|\bréunion\b.*(?:commenc|termin|fini)|الساعة/i
const people_question = /\b(?:hosts?|participants?|attendees?|hôte|how many people|combien de (?:personnes|participants))\b|\bwho(?:'s| is| are| was) (?:invited|attending)\b/i
const about_question = /\b(?:what|why)\b.*\b(?:this|the) (?:meeting|call) (?:about|for)\b|\b(?:sujet|but) de (?:la|cette) réunion\b|\bwhat can you do\b|\bque peux-tu faire\b/i

export function anis_voice_platform_question(question: string) {
  return (
    is_coverage_question(question) ||
    presence_question.test(question) ||
    clock_question.test(question) ||
    (left_question.test(question) && time_question.test(question)) ||
    people_question.test(question) ||
    about_question.test(question)
  )
}

const phrases = {
  English: {
    all_covered: 'All agenda points are covered.',
    covered: 'Covered',
    open: 'Not covered yet',
    touched: 'only mentioned',
    mine: 'your agenda',
    critical: 'critical',
    no_agenda: 'This meeting has no agenda.',
    present: 'In the meeting now',
    nobody: 'Nobody is in the meeting now.',
  },
  French: {
    all_covered: "Tous les points de l'ordre du jour sont couverts.",
    covered: 'Couverts',
    open: 'Pas encore couverts',
    touched: 'seulement mentionné',
    mine: 'votre agenda',
    critical: 'critique',
    no_agenda: "Cette réunion n'a pas d'ordre du jour.",
    present: 'Dans la réunion maintenant',
    nobody: "Personne n'est dans la réunion maintenant.",
  },
  // Modern Standard Arabic, which Darija speakers read too: for Arabic and Darija questions in Arabic letters.
  Arabic: {
    all_covered: 'تمت تغطية كل نقاط جدول الأعمال.',
    covered: 'تمت تغطيتها',
    open: 'لم تتم تغطيتها بعد',
    touched: 'ذُكرت فقط',
    mine: 'جدول أعمالك',
    critical: 'أساسية',
    no_agenda: 'هذا الاجتماع ليس له جدول أعمال.',
    present: 'في الاجتماع الآن',
    nobody: 'لا أحد في الاجتماع الآن.',
  },
} as const

function words(language: string) {
  if (/arabic/i.test(language)) return phrases.Arabic
  return language.toLowerCase().startsWith('fr') || /fran[cç]ais/i.test(language) ? phrases.French : phrases.English
}

// language: the question's (anis_question_language), unless a caller sets it.
export function anis_voice_ground(question: string, answer: citation_answer, meeting: voice_ground_meeting, language = anis_question_language(question)) {
  const say = words(language)
  const state = new Map(meeting.agenda.map((item) => [item.goal_id, item]))

  // 1. Coverage is the Clerk's: a point is covered only when the Clerk says so.
  const covered = answer.covered.filter((entry) => state.get(entry.goal_id)?.state === 'covered')
  let next: citation_answer = { ...answer, covered }

  if (is_coverage_question(question)) {
    // The whole coverage answer from the Clerk's state, critical points first.
    const open = meeting.agenda
      .filter((item) => item.state !== 'covered')
      .sort((a, b) => Number(b.critical) - Number(a.critical))
    const done = meeting.agenda.filter((item) => item.state === 'covered')
    const label = (item: voice_ground_meeting['agenda'][number]) => {
      const notes = [item.private ? say.mine : '', item.critical ? say.critical : '', item.state === 'touched' ? say.touched : ''].filter(Boolean)
      return notes.length ? `${item.title} (${notes.join(', ')})` : item.title
    }
    const name = (item: voice_ground_meeting['agenda'][number]) => (item.private ? `${item.title} (${say.mine})` : item.title)
    const text = !meeting.agenda.length
      ? say.no_agenda
      : !open.length
        ? say.all_covered
        : [`${say.open}: ${open.map(label).join(', ')}.`, done.length ? `${say.covered}: ${done.map(name).join(', ')}.` : '']
            .filter(Boolean)
            .join(' ')
    const spans = new Map(answer.covered.map((entry) => [entry.goal_id, entry.span_ids]))
    next = {
      ...next,
      answer: text,
      // Covered points keep the phrases the model cited for them, when it cited any.
      covered: done.filter((item) => spans.has(item.goal_id)).map((item) => ({ goal_id: item.goal_id, span_ids: spans.get(item.goal_id)! })),
      uncovered: open.map((item) => ({ goal_id: item.goal_id, title: item.title, evidence: 'no covering span' as const })),
      not_sure: [],
    }
  }

  // 2. Who is here comes from presence (LiveKit), never from who spoke.
  if (presence_question.test(question) && meeting.people.length && meeting.people.every((person) => person.in_room !== null)) {
    const here = meeting.people.filter((person) => person.in_room).map((person) => person.display_name)
    next = { ...next, answer: here.length ? `${say.present}: ${here.join(', ')}.` : say.nobody, span_ids: [], not_sure: [] }
  }

  return next
}
