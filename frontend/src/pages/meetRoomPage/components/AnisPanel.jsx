import { useEffect, useRef, useState } from 'react'
import { BiCheck, BiSolidFlag, BiMicrophone, BiChevronDown, BiPencil, BiUpArrowAlt } from 'react-icons/bi'
import AnisMark from '../../../components/anis/AnisMark'
import AnisBriefEditor from '../../../components/anis/AnisBriefEditor'
import { formatClock } from '../../../lib/anis'

const SUGGESTIONS = [
  'Did I forget anything important?',
  "How's our time?",
  'What are we discussing now?',
  'What have we covered?',
]

const STATE_LABEL = { covered: 'Covered', touched: 'Mentioned', open: 'Not yet' }

function StateIcon({ state }) {
  if (state === 'covered')
    return (
      <span className='w-5 h-5 shrink-0 grid place-items-center rounded-full bg-primary-blue_accent text-white'>
        <BiCheck className='w-4 h-4' />
      </span>
    )
  if (state === 'touched')
    return (
      <span className='w-5 h-5 shrink-0 rounded-full border-2 border-primary-blue_accent/70 overflow-hidden'>
        <span className='block w-1/2 h-full bg-primary-blue_accent/70' />
      </span>
    )
  return <span className='w-5 h-5 shrink-0 rounded-full border-2 border-white/20' />
}

function Quote({ quote }) {
  return (
    <blockquote className='border-l-2 border-white/15 pl-3 py-0.5'>
      <p className='font-inter text-[12px] leading-relaxed text-white/70 select-text'>“{quote.text}”</p>
      <p className='font-inter text-[11px] text-white/35 mt-0.5'>{quote.speaker} · {formatClock(quote.at)}</p>
    </blockquote>
  )
}

function AgendaRow({ item, isCurrent, open, onToggle, onMark }) {
  return (
    <li className='rounded-[14px] transition-colors hover:bg-white/[0.03]'>
      <button
        type='button'
        onClick={onToggle}
        aria-expanded={open}
        className='w-full min-h-11 flex items-center gap-3 px-2.5 py-2 text-left cursor-pointer'
      >
        <StateIcon state={item.state} />
        <span className='flex-1 min-w-0'>
          <span className={`block font-inter text-[13px] leading-snug ${item.state === 'covered' ? 'text-white/50' : 'text-white'}`}>
            {item.title}
          </span>
          <span className='flex items-center gap-1.5 font-inter text-[11px] text-white/40'>
            {isCurrent && (
              <span className='inline-flex items-center gap-1 text-primary-blue_accent font-semibold'>
                <span className='w-1.5 h-1.5 rounded-full bg-primary-blue_accent animate-pulse' /> Now
              </span>
            )}
            {isCurrent && <span aria-hidden='true'>·</span>}
            {STATE_LABEL[item.state]}
            {item.hits > 0 && item.manual !== 'done' && <span>· {item.hits} mention{item.hits > 1 ? 's' : ''}</span>}
          </span>
        </span>
        {item.critical && (
          <BiSolidFlag className={`w-4 h-4 shrink-0 ${item.state === 'covered' ? 'text-white/25' : 'text-primary-red_accent'}`} aria-label='Critical' />
        )}
        <BiChevronDown className={`w-4 h-4 shrink-0 text-white/35 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className='anis-in flex flex-col gap-2.5 pl-[42px] pr-3 pb-3'>
          {item.cue && <p className='font-inter text-[12px] text-white/55'>Covered by the cue “{item.cue}”</p>}
          {item.evidence
            ? <blockquote className='border-l-2 border-white/15 pl-3 py-0.5 font-inter text-[12px] leading-relaxed text-white/70 select-text'>“{item.evidence}”</blockquote>
            : item.quotes.length > 0
            ? item.quotes.map((quote) => <Quote key={quote.id} quote={quote} />)
            : <p className='font-inter text-[12px] text-white/40'>Nothing heard about this yet.</p>}
          <div>
            <button
              type='button'
              onClick={() => onMark(item.state === 'covered' ? (item.manual === 'done' ? null : 'open') : 'done')}
              className='h-8 px-3.5 rounded-full border border-white/15 font-montserrat text-[11px] font-semibold text-white/80 hover:bg-white/[0.08] transition-colors cursor-pointer'
            >
              {item.state === 'covered' ? 'Not done yet' : 'Mark as done'}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

function TimeBar({ elapsed, minutes }) {
  if (elapsed == null)
    return null
  const planned = minutes * 60
  const share = planned ? elapsed / planned : 0
  const over = share > 1
  const late = share >= 0.8
  return (
    <div className='flex flex-col gap-1.5'>
      <div className='flex items-baseline justify-between font-inter text-[11px] tabular-nums'>
        <span className='text-white/70'>{formatClock(elapsed)}</span>
        <span className={over ? 'text-primary-red_accent font-semibold' : 'text-white/40'}>
          {over ? `+${formatClock(elapsed - planned)} over` : `${formatClock(planned - elapsed)} left of ${minutes} min`}
        </span>
      </div>
      <div className='h-1 rounded-full bg-white/[0.08] overflow-hidden' role='progressbar' aria-label='Meeting time' aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(share * 100))}>
        <div
          className={`h-full rounded-full transition-[width] duration-1000 ${over ? 'bg-primary-red_accent' : late ? 'bg-amber-400' : 'bg-white/70'}`}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </div>
    </div>
  )
}

function ProgressRing({ done, total }) {
  const r = 15
  const length = 2 * Math.PI * r
  return (
    <span className='relative w-10 h-10 grid place-items-center shrink-0' title={`${done} of ${total} points covered`}>
      <svg viewBox='0 0 36 36' className='absolute inset-0 -rotate-90'>
        <circle cx='18' cy='18' r={r} fill='none' strokeWidth='3' className='stroke-white/[0.08]' />
        <circle
          cx='18' cy='18' r={r} fill='none' strokeWidth='3' strokeLinecap='round'
          className='stroke-primary-blue_accent transition-[stroke-dashoffset] duration-700'
          strokeDasharray={length}
          strokeDashoffset={length * (1 - (total ? done / total : 0))}
        />
      </svg>
      <span className='font-montserrat text-[11px] font-semibold tabular-nums text-white'>{done}/{total}</span>
    </span>
  )
}

function FeedEntry({ entry, itemsById, onEditBrief }) {
  if (entry.kind === 'question')
    return (
      <div className='anis-in flex justify-end'>
        <p className='max-w-[85%] rounded-[18px] rounded-br-md bg-primary-blue_accent px-3.5 py-2 font-inter text-[13px] leading-snug text-white'>
          {entry.source === 'voice' && <BiMicrophone className='inline w-3.5 h-3.5 -mt-0.5 mr-1 opacity-70' aria-label='Asked by voice' />}
          {entry.text}
        </p>
      </div>
    )

  if (entry.kind === 'nudge')
    return (
      <div className={`anis-in rounded-[16px] border px-3.5 py-3 ${entry.tone === 'alert' ? 'border-primary-red_accent/40 bg-primary-red_accent/[0.08]' : 'border-amber-400/30 bg-amber-400/[0.06]'}`}>
        <p className={`font-montserrat text-[12px] font-semibold ${entry.tone === 'alert' ? 'text-[#ff6b6e]' : 'text-amber-300'}`}>
          {entry.from ? `${entry.from} · ` : ''}{entry.title} <span className='font-inter font-normal text-white/35'>· {formatClock(entry.at)}</span>
        </p>
        <p className='mt-0.5 font-inter text-[13px] leading-snug text-white/80'>{entry.text}</p>
      </div>
    )

  const items = (entry.itemIds || []).map((id) => itemsById.get(id)).filter(Boolean)
  return (
    <div className='anis-in flex gap-2.5'>
      <AnisMark size={22} className='mt-0.5' />
      <div className='flex-1 min-w-0 flex flex-col gap-2'>
        <p className='font-inter text-[13px] leading-relaxed text-white/90 select-text'>{entry.text}</p>
        {items.length > 0 && (
          <ul className='flex flex-col gap-1 rounded-[14px] bg-white/[0.04] p-2'>
            {items.map((item) => (
              <li key={item.id} className='flex items-center gap-2 font-inter text-[12px]'>
                <StateIcon state={item.state} />
                <span className={`flex-1 min-w-0 truncate ${item.state === 'covered' ? 'text-white/45' : 'text-white/85'}`}>{item.title}</span>
                {item.critical && item.state !== 'covered' && <BiSolidFlag className='w-3.5 h-3.5 shrink-0 text-primary-red_accent' />}
              </li>
            ))}
          </ul>
        )}
        {entry.quotes?.map((quote, index) => <Quote key={quote.id || index} quote={quote} />)}
        {entry.notSure?.length > 0 && (
          <ul className='flex flex-col gap-0.5 font-inter text-[11px] leading-snug text-white/45'>
            {entry.notSure.map((reason, index) => <li key={index}>Not sure: {reason}</li>)}
          </ul>
        )}
        {entry.action === 'brief' && (
          <button type='button' onClick={onEditBrief} className='self-start h-8 px-3.5 rounded-full bg-white text-black font-montserrat text-[11px] font-semibold cursor-pointer hover:bg-white/90'>
            Write the agenda
          </button>
        )}
      </div>
    </div>
  )
}

export default function AnisPanel({ anis, visible, inputRef, onEnableListening })
{
  const { brief, analysis } = anis
  const [editing, setEditing] = useState(false)
  const [openItem, setOpenItem] = useState(null)
  const [question, setQuestion] = useState('')
  const [elapsed, setElapsed] = useState(() => anis.getElapsed())
  const feedEndRef = useRef(null)
  const hasAgenda = analysis.items.length > 0
  const itemsById = new Map(analysis.items.map((item) => [item.id, item]))
  const { getElapsed, markSeen } = anis

  // The clock only ticks while the panel is on screen.
  useEffect(() => {
    if (!visible)
      return
    setElapsed(getElapsed())
    const tick = setInterval(() => setElapsed(getElapsed()), 1000)
    return () => clearInterval(tick)
  }, [visible, getElapsed])

  useEffect(() => {
    if (visible)
      markSeen()
  }, [visible, markSeen, anis.feed.length])

  const { setPanelVisible } = anis
  useEffect(() => {
    setPanelVisible(visible)
    return () => setPanelVisible(false)
  }, [visible, setPanelVisible])

  useEffect(() => {
    if (visible)
      feedEndRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [visible, anis.feed.length, anis.thinking])

  const send = (text) => {
    const value = (text ?? question).trim()
    if (!value)
      return
    anis.ask(value)
    setQuestion('')
  }

  const status = !anis.listening
    ? 'Not listening'
    : anis.hearing
      ? 'Listening…'
      : anis.transcriptCount
        ? `Listening · ${anis.transcriptCount} phrase${anis.transcriptCount > 1 ? 's' : ''} heard`
        : 'Listening · waiting for someone to speak'

  if (editing)
    return (
      <div className='h-full flex flex-col'>
        <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-4 pt-1 pb-4'>
          <p className='font-inter text-[12px] leading-relaxed text-white/50 mb-4'>
            {anis.isHost
              ? 'This is the meeting\'s agenda. Anis follows it live and warns only you about the critical points before time runs out. People in the meeting can ask Anis about it.'
              : 'Your private agenda. Anis follows it live and warns only you before time runs out. The host and the others don\'t see it.'}
          </p>
          <AnisBriefEditor value={brief} onChange={anis.setBrief} autoFocus={!hasAgenda} roomCode={anis.roomCode} />
        </div>
        <div className='shrink-0 p-3 border-t border-white/[0.08]'>
          <button
            type='button'
            onClick={() => setEditing(false)}
            className='h-11 w-full rounded-full bg-primary-blue_accent hover:bg-blue-500 font-montserrat text-[13px] font-semibold text-white transition-colors cursor-pointer'
          >
            Done
          </button>
        </div>
      </div>
    )

  return (
    <div className='h-full flex flex-col'>
      <div className='shrink-0 flex items-center gap-3 px-4 pb-3'>
        <AnisMark size={36} live={anis.listening && anis.hearing} muted={!anis.listening} />
        <div className='flex-1 min-w-0'>
          <p className='font-montserrat text-[14px] font-semibold text-white'>Anis</p>
          <p className='font-inter text-[11px] text-white/45 truncate' aria-live='polite'>{status}</p>
        </div>
        {hasAgenda && <ProgressRing done={analysis.covered.length} total={analysis.items.length} />}
      </div>

      <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-4'>
        {!anis.listening && (
          <div className='mx-1 rounded-[16px] bg-white/[0.05] p-3.5 flex flex-col gap-2.5'>
            <p className='font-inter text-[12px] leading-relaxed text-white/70'>
              Anis follows the meeting through live captions. Turn them on and it starts listening; nothing is sent anywhere new.
            </p>
            <button
              type='button'
              onClick={onEnableListening}
              className='self-start h-8 px-3.5 rounded-full bg-white text-black font-montserrat text-[11px] font-semibold hover:bg-white/90 transition-colors cursor-pointer'
            >
              Turn on captions
            </button>
          </div>
        )}

        {hasAgenda ? (
          <section className='flex flex-col gap-3'>
            <div className='px-1 flex flex-col gap-3'>
              {!anis.isHost && (
                <p className='font-inter text-[10px] font-semibold uppercase tracking-wider text-white/35'>
                  Your private agenda · only you see it
                </p>
              )}
              {brief.goal && (
                <p className='font-inter text-[12px] leading-relaxed text-white/55'>
                  <span className='text-white/35'>Goal · </span>{brief.goal}
                </p>
              )}
              <TimeBar elapsed={elapsed} minutes={brief.minutes} />
            </div>
            <ul className='flex flex-col'>
              {analysis.items.map((item) => (
                <AgendaRow
                  key={item.id}
                  item={item}
                  isCurrent={analysis.current?.id === item.id}
                  open={openItem === item.id}
                  onToggle={() => setOpenItem(openItem === item.id ? null : item.id)}
                  onMark={(value) => anis.markItem(item.id, value)}
                />
              ))}
            </ul>
            <button
              type='button'
              onClick={() => setEditing(true)}
              className='self-start ml-1 h-8 px-3 flex items-center gap-1.5 rounded-full font-montserrat text-[11px] font-semibold text-white/55 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer'
            >
              <BiPencil className='w-3.5 h-3.5' /> {anis.isHost ? 'Edit agenda' : 'Edit my agenda'}
            </button>
          </section>
        ) : (
          <section className='mx-1 rounded-[18px] border border-dashed border-white/15 px-4 py-5 flex flex-col items-center text-center gap-2'>
            <p className='font-montserrat text-[14px] font-semibold text-white'>Brief Anis</p>
            <p className='font-inter text-[12px] leading-relaxed text-white/50 max-w-[260px]'>
              {anis.isHost
                ? 'Tell it what this meeting must cover. It checks every point against what is said, and warns you before you miss one.'
                : 'Write the points you want to get out of this meeting. Only you see them. Anis checks them against what is said, and warns you before you miss one.'}
            </p>
            <button
              type='button'
              onClick={() => setEditing(true)}
              className='mt-1 h-9 px-5 rounded-full bg-primary-blue_accent hover:bg-blue-500 font-montserrat text-[12px] font-semibold text-white transition-colors cursor-pointer'
            >
              {anis.isHost ? 'Add the agenda' : 'Add my private agenda'}
            </button>
          </section>
        )}

        {(anis.feed.length > 0 || anis.thinking) && (
          <section className='flex flex-col gap-3 px-1' aria-label='Conversation with Anis' aria-live='polite'>
            <div className='flex items-center gap-3 font-inter text-[10px] font-semibold uppercase tracking-wider text-white/30'>
              <span className='h-px flex-1 bg-white/[0.08]' />Conversation<span className='h-px flex-1 bg-white/[0.08]' />
            </div>
            {anis.feed.map((entry) => (
              <FeedEntry key={entry.id} entry={entry} itemsById={itemsById} onEditBrief={() => setEditing(true)} />
            ))}
            {anis.thinking && (
              <div className='flex items-center gap-2.5'>
                <AnisMark size={22} live />
                <span className='flex gap-1' aria-label='Anis is thinking'>
                  {[0, 1, 2].map((dot) => (
                    <span key={dot} className='anis-dot w-1.5 h-1.5 rounded-full bg-white/70' style={{ animationDelay: `${dot * 0.15}s` }} />
                  ))}
                </span>
              </div>
            )}
          </section>
        )}
        <div ref={feedEndRef} />
      </div>

      <div className='shrink-0 border-t border-white/[0.08] pt-2.5 pb-3 flex flex-col gap-2.5'>
        {anis.captureDown && (
          <p role='status' className='mx-3 rounded-[12px] bg-amber-400/[0.08] px-3 py-2 font-inter text-[12px] text-amber-200'>
            Voice capture unavailable, type to Anis
          </p>
        )}
        {(anis.talk !== 'off' || anis.talkError) && (
          <p role='status' className={`px-4 font-inter text-[12px] ${anis.talk === 'hold' ? 'text-white' : 'text-white/60'}`}>
            {anis.talk === 'opening' ? 'Keep holding…' : anis.talk === 'hold' ? <><span className='font-semibold'>Listening… release to send.</span> <span className='text-white/60'>Only Anis hears you.</span></> : anis.talk === 'wait' ? 'Writing down your question…' : anis.talkError}
          </p>
        )}
        <div className='meet-scrollbar flex gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none]'>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type='button'
              onClick={() => send(suggestion)}
              className='shrink-0 h-8 px-3 rounded-full border border-white/12 font-inter text-[12px] text-white/70 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap'
            >
              {suggestion}
            </button>
          ))}
        </div>
        <form
          className='flex items-center gap-2 px-3'
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input
            ref={inputRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder='Ask Anis, or hold to talk'
            aria-label='Ask Anis'
            className='flex-1 min-w-0 h-11 rounded-full bg-white/[0.06] border border-transparent px-4 font-inter text-[13px] text-white placeholder:text-white/35 outline-none focus:border-white/20 focus:bg-white/[0.08] transition-colors'
          />
          <button
            type='button'
            disabled={anis.talk === 'wait'}
            aria-label='Hold to ask Anis in private'
            aria-pressed={anis.talk === 'hold'}
            title='Hold to ask in private: the meeting does not hear you'
            onPointerDown={(e) => {
              if (e.button !== 0)
                return
              // Keeps the release here even when the pointer slides off the button.
              e.currentTarget.setPointerCapture(e.pointerId)
              anis.startTalk()
            }}
            onPointerUp={anis.stopTalk}
            onPointerCancel={anis.stopTalk}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key !== ' ' && e.key !== 'Enter')
                return
              e.preventDefault()
              if (!e.repeat)
                anis.startTalk()
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter')
                anis.stopTalk()
            }}
            onBlur={anis.stopTalk}
            className={`shrink-0 w-11 h-11 grid place-items-center rounded-full touch-none select-none transition-[background-color,transform,box-shadow] duration-200 motion-reduce:transition-none cursor-pointer disabled:text-white/30 disabled:cursor-default ${anis.talk === 'hold' ? 'bg-primary-red_accent text-white scale-115 ring-4 ring-primary-red_accent/30' : anis.talk === 'opening' ? 'bg-white/[0.2] text-white' : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.14]'}`}
          >
            <BiMicrophone className={`w-5 h-5 ${anis.talk === 'hold' ? 'animate-pulse motion-reduce:animate-none' : ''}`} aria-hidden='true' />
          </button>
          <button
            type='submit'
            disabled={!question.trim()}
            aria-label='Ask'
            className='shrink-0 w-11 h-11 grid place-items-center rounded-full bg-primary-blue_accent text-white hover:bg-blue-500 disabled:bg-white/[0.08] disabled:text-white/30 disabled:cursor-default transition-colors cursor-pointer'
          >
            <BiUpArrowAlt className='w-5 h-5' />
          </button>
        </form>
      </div>
    </div>
  )
}
