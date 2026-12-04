import { useState } from 'react'
import { BiCheck, BiSolidFlag } from 'react-icons/bi'
import AtlasMark from './AtlasMark'
import { analyze, formatClock, loadBrief, loadMemory, recapText } from '../../lib/atlas'
import { copyText } from '../../lib/utils'
import { notify } from '../../services/notifications'

const STATE_TEXT = { covered: 'Covered', touched: 'Only mentioned', open: 'Missed' }

// What Atlas made of the meeting: each point of the brief, covered or missed, with the
// last thing said about it. Shown only when there was a brief.
export default function AtlasRecap({ roomCode }) {
  const [data] = useState(() => {
    if (!roomCode)
      return null
    const brief = loadBrief(roomCode)
    if (!brief?.items.length)
      return null
    const memory = loadMemory(roomCode)
    return { brief, analysis: analyze(brief, memory.transcript, memory.manual, memory.elapsed || 0), elapsed: memory.elapsed }
  })
  const [copied, setCopied] = useState(false)

  if (!data)
    return null
  const { brief, analysis, elapsed } = data
  const missedCritical = analysis.criticalOpen.length

  const copy = async () => {
    try {
      await copyText(recapText(brief, analysis, elapsed))
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      notify.error('Could not copy the recap.')
    }
  }

  return (
    <section aria-labelledby='atlas-recap-title' className='w-full mt-10 rounded-[20px] border border-white/10 bg-white/[0.02] p-4 sm:p-5 text-left'>
      <div className='flex items-center gap-3'>
        <AtlasMark size={32} />
        <div className='flex-1 min-w-0'>
          <h2 id='atlas-recap-title' className='font-montserrat text-[14px] font-semibold text-white'>Atlas recap</h2>
          <p className='font-inter text-[12px] text-white/45'>
            {analysis.covered.length} of {analysis.items.length} points covered
            {elapsed ? ` · ${formatClock(elapsed)}${brief.minutes ? ` of ${brief.minutes} min` : ''}` : ''}
          </p>
        </div>
        <button
          type='button'
          onClick={copy}
          className={`shrink-0 h-9 px-4 rounded-full font-montserrat text-[12px] font-semibold transition-colors cursor-pointer ${copied ? 'bg-white text-black' : 'border border-white/20 text-white hover:bg-white/[0.08]'}`}
        >
          <span aria-live='polite'>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {brief.goal && <p className='mt-3 font-inter text-[12px] leading-relaxed text-white/55'><span className='text-white/35'>Goal · </span>{brief.goal}</p>}

      <ul className='mt-4 flex flex-col gap-3'>
        {analysis.items.map((item) => {
          const quote = item.quotes.at(-1)
          return (
            <li key={item.id} className='flex gap-3'>
              {item.state === 'covered'
                ? <span className='mt-0.5 w-5 h-5 shrink-0 grid place-items-center rounded-full bg-primary-blue_accent text-white'><BiCheck className='w-4 h-4' /></span>
                : <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-full border-2 ${item.critical ? 'border-primary-red_accent' : 'border-white/25'}`} />}
              <div className='flex-1 min-w-0'>
                <p className='flex items-center gap-1.5 font-inter text-[13px] text-white'>
                  <span className='min-w-0'>{item.title}</span>
                  {item.critical && <BiSolidFlag className={`w-3.5 h-3.5 shrink-0 ${item.state === 'covered' ? 'text-white/30' : 'text-primary-red_accent'}`} aria-label='Critical' />}
                </p>
                <p className={`font-inter text-[11px] ${item.state !== 'covered' && item.critical ? 'text-[#ff6b6e]' : 'text-white/40'}`}>
                  {STATE_TEXT[item.state]}
                  {quote && <span className='text-white/40'> · {quote.speaker}: “{quote.text.length > 70 ? `${quote.text.slice(0, 70)}…` : quote.text}”</span>}
                </p>
              </div>
            </li>
          )
        })}
      </ul>

      {missedCritical > 0 && (
        <p className='mt-4 rounded-[12px] bg-primary-red_accent/[0.08] px-3 py-2.5 font-inter text-[12px] leading-relaxed text-white/75'>
          {missedCritical === 1 ? 'A critical point was' : `${missedCritical} critical points were`} left open. Worth a follow-up message or a short call.
        </p>
      )}
    </section>
  )
}
