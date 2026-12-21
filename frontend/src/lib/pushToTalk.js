// Push-to-talk (book §10): what you say while holding the button is a question to Anis, with no
// name needed. The words come from your own captions, which arrive a few seconds after you speak.

// A shorter press is a tap by mistake.
export const TALK_MIN_MS = 300
// Held this long, the question ends by itself.
export const TALK_MAX_MS = 30000
// A microphone opened for the question stays open this long after the button is let go: speech-to-
// text needs a short silence to know the phrase is over.
export const TALK_MIC_TAIL_MS = 1200
// After the button is let go: a phrase that arrives then is the end of the question, once nothing
// more follows it.
const QUIET_MS = 800
// Phrases already heard and nothing new since: the person had stopped before letting go.
const TAIL_MS = 4500
// Nothing heard at all.
const GIVE_UP_MS = 10000

// talk = { releasedAt, lastAt, phrases: [{ id, text }] }. 'wait', 'ask' or 'failed'.
export function talkOutcome(talk, now) {
  if (talk.releasedAt === null)
    return 'wait'
  const since = now - talk.releasedAt
  if (talk.phrases.length) {
    if (talk.lastAt >= talk.releasedAt ? now - talk.lastAt >= QUIET_MS : since >= TAIL_MS)
      return 'ask'
    return 'wait'
  }
  return since >= GIVE_UP_MS ? 'failed' : 'wait'
}
