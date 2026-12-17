import { BiX } from 'react-icons/bi'
import AdelMark from '../../../components/adel/AdelMark'
import { clauseInfo, packName } from '../../../lib/adel'

// A high flag, at the top of the meeting for the host and moderators. Adel raises it; what to
// do about it (pause, steer the conversation, nothing) stays a person's call.
export default function AdelAlert({ flag, onOpen, onDismiss }) {
  if (!flag)
    return null
  const clause = clauseInfo(flag.pack_id, flag.clause_id)
  return (
    <div
      role='alert'
      className='adel-in pointer-events-auto w-full rounded-[20px] border border-amber-500/45 bg-[#111]/95 backdrop-blur-xl shadow-[0_16px_48px_rgba(0,0,0,0.6)] p-3.5 flex gap-3'
    >
      <AdelMark size={30} flagged high pulse={1} />
      <div className='flex-1 min-w-0'>
        <p className='font-montserrat text-[13px] font-semibold text-amber-400'>
          Adel · {packName(flag.pack_id)}{clause.ref ? ` ${clause.ref}` : ''}
        </p>
        <p className='mt-0.5 font-inter text-[13px] leading-snug text-white/85'>{flag.note}</p>
        <p className='mt-1 font-inter text-[11px] text-white/40'>This pack flags this clause. Adel does not certify.</p>
        <button
          type='button'
          onClick={onOpen}
          className='mt-2.5 h-8 px-3.5 rounded-full bg-amber-500 hover:bg-amber-400 text-black font-montserrat text-[11px] font-semibold transition-colors cursor-pointer'
        >
          Review flag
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
