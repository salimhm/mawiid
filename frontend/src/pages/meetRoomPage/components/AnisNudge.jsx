import { useEffect, useRef } from 'react'
import { BiX, BiSolidFlag } from 'react-icons/bi'
import AnisMark from '../../../components/anis/AnisMark'

// Anis speaking up by itself: a short card at the top of the meeting.
export function AnisNudge({ nudge, onOpen, onDismiss }) {
  if (!nudge)
    return null
  const alert = nudge.tone === 'alert'
  return (
    <div
      role='status'
      className={`anis-in pointer-events-auto w-full rounded-[20px] border bg-[#111]/95 backdrop-blur-xl shadow-[0_16px_48px_rgba(0,0,0,0.6)] p-3.5 flex gap-3 ${alert ? 'border-primary-red_accent/40' : 'border-amber-400/30'}`}
    >
      <AnisMark size={30} alert={alert} />
      <div className='flex-1 min-w-0'>
        <p className={`font-montserrat text-[13px] font-semibold ${alert ? 'text-[#ff6b6e]' : 'text-amber-300'}`}>
          {nudge.from || 'Anis'} · {nudge.title}
        </p>
        <p className='mt-0.5 font-inter text-[13px] leading-snug text-white/85'>{nudge.text}</p>
        <button
          type='button'
          onClick={onOpen}
          className='mt-2.5 h-8 px-3.5 rounded-full bg-white text-black font-montserrat text-[11px] font-semibold hover:bg-white/90 transition-colors cursor-pointer'
        >
          {nudge.from ? 'Show' : 'Show agenda'}
        </button>
      </div>
      <button
        type='button'
        onClick={onDismiss}
        aria-label='Dismiss'
        className='shrink-0 -mt-1 -mr-1 w-8 h-8 grid place-items-center rounded-full text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
      >
        <BiX className='w-5 h-5' />
      </button>
    </div>
  )
}

// Leaving while a critical point is still open: Anis asks once before you go.
export function AnisLeaveCheck({ items, onStay, onLeave }) {
  const stayRef = useRef(null)

  useEffect(() => {
    stayRef.current?.focus()
    const handleKey = (e) => {
      if (e.key === 'Escape')
        onStay()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onStay])

  return (
    <div className='fixed inset-0 z-[72] grid place-items-center bg-black/70 backdrop-blur-sm px-4 more-fade' onClick={onStay}>
      <div
        role='alertdialog'
        aria-modal='true'
        aria-labelledby='anis-leave-title'
        aria-describedby='anis-leave-text'
        onClick={(e) => e.stopPropagation()}
        className='anis-in w-full max-w-[380px] rounded-[24px] border border-white/10 bg-[#111] p-6 flex flex-col gap-4 text-white shadow-[0_24px_64px_rgba(0,0,0,0.7)]'
      >
        <AnisMark size={40} alert />
        <div>
          <h2 id='anis-leave-title' className='font-montserrat text-[18px] font-semibold'>Before you go</h2>
          <p id='anis-leave-text' className='mt-1 font-inter text-[13px] leading-relaxed text-white/60'>
            {items.length === 1 ? 'This critical point has' : `These ${items.length} critical points have`} not been covered yet.
          </p>
        </div>
        <ul className='flex flex-col gap-1.5'>
          {items.map((item) => (
            <li key={item.id} className='flex items-center gap-2.5 rounded-[12px] bg-white/[0.05] px-3 py-2.5 font-inter text-[13px]'>
              <BiSolidFlag className='w-4 h-4 shrink-0 text-primary-red_accent' />
              <span className='flex-1 min-w-0'>{item.title}</span>
              <span className='font-inter text-[11px] text-white/40'>{item.state === 'touched' ? 'Mentioned' : 'Not yet'}</span>
            </li>
          ))}
        </ul>
        <div className='grid grid-cols-2 gap-2 mt-1'>
          <button
            type='button'
            onClick={onLeave}
            className='h-12 rounded-full border border-white/20 font-montserrat text-[13px] font-semibold text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
          >
            Leave anyway
          </button>
          <button
            ref={stayRef}
            type='button'
            onClick={onStay}
            className='h-12 rounded-full bg-primary-blue_accent hover:bg-blue-500 font-montserrat text-[13px] font-semibold text-white transition-colors cursor-pointer'
          >
            Stay
          </button>
        </div>
      </div>
    </div>
  )
}
