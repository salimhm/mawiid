import { useEffect, useRef, useState } from 'react'
import { BiCopy, BiCheck, BiMicrophone, BiUpArrowAlt, BiHide, BiRevision, BiPencil, BiTable } from 'react-icons/bi'
import AzimuthMark from '../../../components/azimuth/AzimuthMark'
import { formatClock } from '../../../lib/anis'
import { copyText } from '../../../lib/utils'
import { ASK_ERRORS, QUESTION_MAX, QUESTION_MIN, REFUSAL, answerDirection, figureParts, splitSource } from '../../../lib/azimuth'

const SUGGESTIONS = [
  'How much did we sell in Q3 2026?',
  'Combien de ventes à Casablanca au T3 ?',
  'Top 5 cities by sales this year',
]

function Sentence({ text, className = '' }) {
  return (
    <p dir='auto' className={`font-inter text-[13px] leading-relaxed text-white/85 select-text ${className}`}>
      {figureParts(text).map((part, index) => (part.figure
        ? <span key={index} className='font-semibold text-teal-300 whitespace-nowrap'>{part.text}</span>
        : <span key={index}>{part.text}</span>))}
    </p>
  )
}

function Question({ entry }) {
  return (
    <div className='flex flex-col items-end gap-1 pl-10'>
      <p dir='auto' className='rounded-[18px] rounded-br-md bg-white/[0.08] px-3.5 py-2 font-inter text-[13px] leading-relaxed text-white select-text'>
        {entry.question}
      </p>
      <p className='flex items-center gap-1 font-inter text-[10px] text-white/35'>
        {entry.source === 'voice' && <><BiMicrophone className='w-3 h-3' aria-hidden='true' /><span>Spoken ·</span></>}
        <span className='tabular-nums'>{formatClock(entry.at || 0)}</span>
      </p>
    </div>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type='button'
      onClick={async () => {
        try {
          await copyText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1400)
        } catch {
          // Clipboard blocked: the text can still be selected.
        }
      }}
      aria-label={copied ? 'Answer copied' : 'Copy the answer'}
      className='w-8 h-8 grid place-items-center rounded-full text-white/40 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
    >
      {copied ? <BiCheck className='w-4 h-4 text-teal-300' /> : <BiCopy className='w-4 h-4' />}
    </button>
  )
}

// A figure from an approved view: the figure first, then the sentence, then where it came from.
function Bearing({ entry }) {
  const { result } = entry
  const { body, source } = splitSource(result.text)
  const figures = figureParts(body).filter((part) => part.figure)
  const lead = figures.length === 1 ? figures[0].text.trim() : null
  const view = result.viewTitle || source?.split('·')[0]?.trim() || result.viewId
  return (
    <article dir={answerDirection(entry.language, result.text)} className='adel-in rounded-[18px] border border-teal-300/20 bg-gradient-to-b from-teal-400/[0.07] to-transparent p-3.5 flex flex-col gap-3'>
      <div className='flex items-start gap-3'>
        <AzimuthMark size={22} found settle={1} className='mt-0.5' />
        <div className='flex-1 min-w-0 flex flex-col gap-1.5'>
          {lead && (
            <p dir='auto' className='font-montserrat text-[26px] leading-tight font-semibold text-teal-300 tracking-tight tabular-nums break-words'>
              <span className='azimuth-figure pb-0.5'>{lead}</span>
            </p>
          )}
          <Sentence text={body} className={lead ? 'text-white/70' : ''} />
        </div>
        <CopyButton text={result.text} />
      </div>

      <div className='flex flex-col gap-2 rounded-[14px] bg-black/30 px-3 py-2.5'>
        <p className='flex items-center gap-2 font-inter text-[12px] text-white/75 min-w-0'>
          <BiTable className='w-4 h-4 shrink-0 text-teal-300/80' aria-hidden='true' />
          <span className='truncate' dir='auto' title={result.viewId || undefined}>{view ? `from: ${view}` : 'Approved view'}</span>
          <span className='ms-auto shrink-0 tabular-nums text-white/40'>{result.rowCount} {result.rowCount === 1 ? 'row' : 'rows'}</span>
        </p>
        {result.masked.length > 0 && (
          <p className='flex items-center gap-2 font-inter text-[11px] text-white/50' title={result.masked.join(', ')}>
            <BiHide className='w-4 h-4 shrink-0' aria-hidden='true' />
            {result.masked.length} {result.masked.length === 1 ? 'column' : 'columns'} masked under your access
          </p>
        )}
      </div>
      <p className='font-inter text-[10px] uppercase tracking-[0.08em] text-white/30'>From company data · not from the meeting</p>
    </article>
  )
}

// A refusal is an answer, not an error: a neutral card (no red, no error icon) with the
// backend's sentence as it is. Only a failure (status failed) offers to try again.
function Refusal({ entry, onRetry, onEdit }) {
  const { result } = entry
  const kind = result.refusal || 'not_sure'
  const meta = REFUSAL[kind] || REFUSAL.not_sure
  return (
    <article dir={answerDirection(entry.language, result.text)} className='adel-in rounded-[18px] border border-white/10 bg-white/[0.03] p-3.5 flex flex-col gap-2.5'>
      <div className='flex items-center gap-2.5'>
        <AzimuthMark size={22} dim />
        <span className='inline-flex items-center h-5 px-2 rounded-full bg-white/[0.08] font-montserrat text-[10px] font-bold uppercase tracking-wider text-white/70' dir='ltr'>{meta.label}</span>
      </div>
      <p className='font-inter text-[13px] leading-relaxed text-white/80 select-text whitespace-pre-line'>{result.text}</p>
      {!entry.failed && (kind === 'cap' || kind === 'no_view') && (
        <button type='button' onClick={() => onEdit(entry.question)} className='self-start h-8 px-3 flex items-center gap-1.5 rounded-full border border-white/12 font-montserrat text-[11px] font-semibold text-white/75 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer'>
          <BiPencil className='w-3.5 h-3.5' /> Rephrase
        </button>
      )}
      {entry.failed && (
        <button type='button' onClick={() => onRetry(entry)} className='self-start h-8 px-3 flex items-center gap-1.5 rounded-full border border-white/12 font-montserrat text-[11px] font-semibold text-white/75 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer'>
          <BiRevision className='w-3.5 h-3.5' /> Try again
        </button>
      )}
    </article>
  )
}

function Waiting({ entry }) {
  return (
    <div className='flex items-center gap-2.5 px-1'>
      <AzimuthMark size={22} searching />
      <p className='azimuth-look font-inter text-[12px] text-white/60'>
        {entry.status === 'sending' ? 'Sending your question…' : 'Azimuth is looking…'}
      </p>
    </div>
  )
}

function Problem({ entry, onRetry }) {
  const text = entry.status === 'late'
    ? 'Azimuth did not answer, ask again.'
    : ASK_ERRORS[entry.error] || 'The question could not be sent.'
  const canRetry = entry.status === 'late' || !['room-closed', 'forbidden', 'validation-error'].includes(entry.error)
  return (
    <div className='flex items-start gap-2.5 px-1'>
      <AzimuthMark size={22} dim />
      <div className='flex flex-col gap-1.5'>
        <p className='font-inter text-[12px] leading-relaxed text-white/55'>{text}</p>
        {canRetry && (
          <button type='button' onClick={() => onRetry(entry)} className='self-start flex items-center gap-1.5 font-montserrat text-[11px] font-semibold text-white/70 hover:text-white cursor-pointer'>
            <BiRevision className='w-3.5 h-3.5' /> Try again
          </button>
        )}
      </div>
    </div>
  )
}

function Entry({ entry, onRetry, onEdit }) {
  let reply = null
  if (entry.status === 'sending' || entry.status === 'pending')
    reply = <Waiting entry={entry} />
  else if (entry.status === 'answered' && entry.result)
    reply = entry.result.refusal || entry.failed
      ? <Refusal entry={entry} onRetry={onRetry} onEdit={onEdit} />
      : <Bearing entry={entry} />
  else
    reply = <Problem entry={entry} onRetry={onRetry} />
  return (
    <li className='flex flex-col gap-2.5'>
      <Question entry={entry} />
      {reply}
    </li>
  )
}

export default function AzimuthPanel({ azimuth, visible, inputRef, listening, onEnableListening })
{
  const [question, setQuestion] = useState('')
  const endRef = useRef(null)
  const { entries, availability } = azimuth

  const { setPanelVisible } = azimuth
  useEffect(() => {
    setPanelVisible(visible)
    return () => setPanelVisible(false)
  }, [visible, setPanelVisible])

  const lastStatus = entries.at(-1)?.status
  useEffect(() => {
    if (visible)
      endRef.current?.scrollIntoView({ block: 'end' })
  }, [visible, entries.length, lastStatus])

  const send = (text = question) => {
    if (azimuth.ask(text))
      setQuestion('')
  }
  const edit = (text) => {
    setQuestion(text)
    requestAnimationFrame(() => inputRef?.current?.focus())
  }

  const off = availability === 'off'
  // 410: the meeting has ended, the box stays but is disabled. 403: not a member, no box.
  const closed = availability === 'closed'
  const forbidden = availability === 'forbidden'
  const status = off
    ? 'Azimuth is unavailable right now.'
    : closed
      ? 'The meeting has ended.'
      : azimuth.listeningFor
      ? 'Listening for your question…'
      : azimuth.searching
        ? 'Finding the approved view…'
        : 'Figures from approved company views'
  const length = question.trim().length

  return (
    <div className='h-full flex flex-col'>
      <div className='shrink-0 flex items-center gap-3 px-4 pb-3'>
        <AzimuthMark size={36} searching={azimuth.searching} found={azimuth.found && !azimuth.searching} dim={off} settle={entries.length} />
        <div className='flex-1 min-w-0'>
          <p className='font-montserrat text-[14px] font-semibold text-white'>Azimuth <span className='font-inter font-normal text-[11px] text-white/40'>· Data guide</span></p>
          <p className='font-inter text-[11px] text-white/45 truncate' aria-live='polite'>{status}</p>
        </div>
        {entries.length > 0 && !azimuth.searching && (
          <button type='button' onClick={azimuth.clear} className='shrink-0 h-8 px-3 rounded-full font-montserrat text-[11px] font-semibold text-white/50 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer'>
            Clear
          </button>
        )}
      </div>

      <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-4'>
        {off && (
          <div className='mx-1 rounded-[16px] bg-white/[0.05] p-3.5 flex flex-col gap-1.5' role='status'>
            <p className='font-montserrat text-[12px] font-semibold text-white/85'>Azimuth is unavailable right now.</p>
            <p className='font-inter text-[12px] leading-relaxed text-white/55'>
              He needs the data gate that holds your company's read-only access. Ask your administrator to switch it on, then try again.
            </p>
          </div>
        )}

        {entries.length === 0 ? (
          <section className='flex-1 flex flex-col items-center justify-center text-center gap-3 px-6 py-6'>
            <AzimuthMark size={56} bearing={38} dim={off} />
            <p className='font-montserrat text-[15px] font-semibold text-white'>Ask for a figure</p>
            <p className='font-inter text-[12px] leading-relaxed text-white/50 max-w-[280px]'>
              Azimuth reads only the views your company approved, with your own access. Every figure names its view, and when no view answers, he says so instead of guessing.
            </p>
          </section>
        ) : (
          <ul className='flex flex-col gap-5 px-1' aria-label='Your questions to Azimuth' aria-live='polite'>
            {entries.map((entry) => (
              <Entry key={entry.id} entry={entry} onRetry={azimuth.retry} onEdit={edit} />
            ))}
          </ul>
        )}
        <div ref={endRef} />
      </div>

      {forbidden ? (
        <p className='shrink-0 border-t border-white/[0.08] px-4 py-3 font-inter text-[11px] leading-relaxed text-white/45'>Only people in this meeting can ask Azimuth.</p>
      ) : (
      <div className='shrink-0 border-t border-white/[0.08] pt-2.5 pb-3 flex flex-col gap-2.5'>
        {entries.length === 0 && !closed && (
          <div className='meet-scrollbar flex gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none]'>
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type='button'
                onClick={() => edit(suggestion)}
                className='shrink-0 h-8 px-3 rounded-full border border-white/12 font-inter text-[12px] text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap'
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
        <form
          className='flex items-center gap-2 px-3'
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input
            ref={inputRef}
            dir='auto'
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={QUESTION_MAX}
            disabled={closed}
            placeholder={closed ? 'The meeting has ended.' : listening ? 'Ask for a figure, or say “Azimuth…”' : 'Ask for a figure'}
            aria-label='Ask Azimuth'
            className='flex-1 min-w-0 h-11 rounded-full bg-white/[0.06] border border-transparent px-4 font-inter text-[13px] text-white placeholder:text-white/35 outline-none focus:border-white/20 focus:bg-white/[0.08] disabled:opacity-50 transition-colors'
          />
          <button
            type='submit'
            disabled={closed || length < QUESTION_MIN}
            aria-label='Ask'
            className='shrink-0 w-11 h-11 grid place-items-center rounded-full bg-primary-blue_accent text-white hover:bg-blue-500 disabled:bg-white/[0.08] disabled:text-white/30 disabled:cursor-default transition-colors cursor-pointer'
          >
            <BiUpArrowAlt className='w-5 h-5' />
          </button>
        </form>
        <p className='px-4 font-inter text-[10px] leading-relaxed text-white/30'>
          Only you see your questions and answers.{!listening && onEnableListening && (
            <> To ask by voice, <button type='button' onClick={onEnableListening} className='underline underline-offset-2 hover:text-white/60 cursor-pointer'>turn on captions</button>.</>
          )}
        </p>
      </div>
      )}
    </div>
  )
}
