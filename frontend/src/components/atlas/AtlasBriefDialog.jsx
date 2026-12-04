import { useEffect, useRef, useState } from 'react'
import { BiX } from 'react-icons/bi'
import AtlasMark from './AtlasMark'
import AtlasBriefEditor from './AtlasBriefEditor'

// The brief, written before the meeting starts. Saving hands it to Atlas when you join.
export default function AtlasBriefDialog({ value, onSave, onClose }) {
  const [draft, setDraft] = useState(value)
  const panelRef = useRef(null)

  useEffect(() => {
    const opener = document.activeElement
    const handleKey = (e) => {
      if (e.key === 'Escape')
        onClose()
      if (e.key !== 'Tab' || !panelRef.current)
        return
      const focusable = [...panelRef.current.querySelectorAll('button, input')].filter((el) => !el.disabled && el.offsetParent)
      const first = focusable[0]
      const last = focusable.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
      opener?.focus?.()
    }
  }, [onClose])

  return (
    <div className='fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm more-fade' onClick={onClose}>
      <div
        ref={panelRef}
        role='dialog'
        aria-modal='true'
        aria-labelledby='atlas-brief-title'
        onClick={(e) => e.stopPropagation()}
        className='more-rise sm:[animation:atlasIn_0.28s_cubic-bezier(0.16,1,0.3,1)] w-full sm:max-w-[460px] max-h-[92dvh] flex flex-col rounded-t-[24px] sm:rounded-[24px] border border-white/10 bg-[#0b0b0b] text-white shadow-[0_24px_64px_rgba(0,0,0,0.7)]'
      >
        <div className='shrink-0 flex items-start gap-3 p-5 pb-4'>
          <AtlasMark size={40} />
          <div className='flex-1 min-w-0'>
            <h2 id='atlas-brief-title' className='font-montserrat text-[17px] font-semibold'>Brief Atlas</h2>
            <p className='mt-0.5 font-inter text-[12px] leading-relaxed text-white/50'>
              Your live meeting copilot. It follows these points as people talk, and warns you before a critical one slips. Only you see this.
            </p>
          </div>
          <button type='button' onClick={onClose} aria-label='Close' className='shrink-0 -mt-1 -mr-1 w-9 h-9 grid place-items-center rounded-full text-white/50 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'>
            <BiX className='w-5 h-5' />
          </button>
        </div>
        <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-5 pb-5'>
          <AtlasBriefEditor value={draft} onChange={setDraft} autoFocus />
        </div>
        <div className='shrink-0 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-white/[0.08]'>
          <button
            type='button'
            onClick={() => onSave(draft)}
            className='h-12 w-full rounded-full bg-primary-blue_accent hover:bg-blue-500 font-montserrat text-[14px] font-semibold text-white transition-colors cursor-pointer'
          >
            {draft.items.length ? `Save ${draft.items.length} point${draft.items.length > 1 ? 's' : ''}` : 'Save brief'}
          </button>
        </div>
      </div>
    </div>
  )
}
