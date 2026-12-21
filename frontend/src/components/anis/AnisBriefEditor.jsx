import { useRef, useState } from 'react'
import { BiFlag, BiSolidFlag, BiX, BiPlus } from 'react-icons/bi'
import { ANIS_DURATIONS, ANIS_MAX_ITEMS, newItemId } from '../../lib/anis'

const FIELD = 'w-full h-10 rounded-[12px] bg-white/[0.06] border border-transparent px-3 font-inter text-[13px] text-white placeholder:text-white/35 outline-none focus:border-white/25 focus:bg-white/[0.08] transition-colors'
const LABEL = 'font-montserrat text-[11px] font-semibold uppercase tracking-[0.08em] text-white/45'

// The brief Anis works from: what the meeting is for, how long it should take and the
// points to get through. Points flagged critical are the ones Anis warns about.
export default function AnisBriefEditor({ value, onChange, autoFocus = false }) {
  const [draft, setDraft] = useState('')
  const addRef = useRef(null)
  const items = value.items || []
  const full = items.length >= ANIS_MAX_ITEMS

  const update = (patch) => onChange({ ...value, ...patch })
  const updateItem = (id, patch) => update({ items: items.map((item) => (item.id === id ? { ...item, ...patch } : item)) })
  const removeItem = (id) => update({ items: items.filter((item) => item.id !== id) })

  const addItem = () => {
    const title = draft.trim()
    if (!title || full)
      return
    update({ items: [...items, { id: newItemId(), title, hints: '', critical: false }] })
    setDraft('')
    addRef.current?.focus()
  }

  return (
    <div className='flex flex-col gap-5 text-white'>
      <label className='flex flex-col gap-2'>
        <span className={LABEL}>Goal</span>
        <input
          className={FIELD}
          value={value.goal}
          maxLength={200}
          placeholder='What should this meeting decide?'
          onChange={(e) => update({ goal: e.target.value })}
        />
      </label>

      <div className='flex flex-col gap-2'>
        <span className={LABEL} id='anis-length-label'>Length</span>
        <div role='radiogroup' aria-labelledby='anis-length-label' className='grid grid-cols-5 gap-1 p-1 rounded-full bg-white/[0.06]'>
          {ANIS_DURATIONS.map((minutes) => (
            <button
              key={minutes}
              type='button'
              role='radio'
              aria-checked={value.minutes === minutes}
              onClick={() => update({ minutes })}
              className={`h-8 rounded-full font-montserrat text-[12px] font-semibold tabular-nums transition-colors cursor-pointer ${value.minutes === minutes ? 'bg-white text-black' : 'text-white/60 hover:text-white'}`}
            >
              {minutes}<span className='font-normal opacity-60'> m</span>
            </button>
          ))}
        </div>
      </div>

      <div className='flex flex-col gap-2'>
        <div className='flex items-baseline justify-between'>
          <span className={LABEL}>Points to cover</span>
          <span className='font-inter text-[11px] text-white/35'>
            <BiSolidFlag className='inline w-3 h-3 text-primary-red_accent -mt-0.5' /> critical
          </span>
        </div>

        <ol className='flex flex-col gap-1.5'>
          {items.map((item, index) => (
            <li key={item.id} className='group flex flex-col gap-1 rounded-[14px] p-1 -m-1 focus-within:bg-white/[0.03]'>
              <div className='flex items-center gap-1.5'>
                <span className='w-5 shrink-0 text-center font-montserrat text-[12px] font-semibold text-white/35 tabular-nums'>{index + 1}</span>
                <input
                  className={FIELD}
                  value={item.title}
                  maxLength={80}
                  aria-label={`Point ${index + 1}`}
                  onChange={(e) => updateItem(item.id, { title: e.target.value })}
                />
                <button
                  type='button'
                  aria-pressed={item.critical}
                  aria-label={`Critical: ${item.title}`}
                  title={item.critical ? 'Critical: Anis will warn you' : 'Mark as critical'}
                  onClick={() => updateItem(item.id, { critical: !item.critical })}
                  className={`shrink-0 w-9 h-9 grid place-items-center rounded-full transition-colors cursor-pointer ${item.critical ? 'text-primary-red_accent bg-primary-red_accent/10' : 'text-white/35 hover:text-white hover:bg-white/[0.08]'}`}
                >
                  {item.critical ? <BiSolidFlag className='w-[17px] h-[17px]' /> : <BiFlag className='w-[17px] h-[17px]' />}
                </button>
                <button
                  type='button'
                  aria-label={`Remove ${item.title}`}
                  onClick={() => removeItem(item.id)}
                  className='shrink-0 w-9 h-9 grid place-items-center rounded-full text-white/35 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
                >
                  <BiX className='w-5 h-5' />
                </button>
              </div>
              {/* The cues: hearing one of them is what covers the point. */}
              <input
                className={`${FIELD} h-8 text-[12px] ml-[26px] w-[calc(100%-110px)]`}
                value={item.hints}
                maxLength={160}
                aria-label={`Cue words for ${item.title}`}
                placeholder='Cue words, one is enough: price, cost…'
                onChange={(e) => updateItem(item.id, { hints: e.target.value })}
              />
            </li>
          ))}
        </ol>

        {items.some((item) => !item.hints?.trim()) && (
          <p className='font-inter text-[11px] leading-snug text-amber-300/80'>
            Add cue words, separated by commas. Anis marks a point covered when it hears one of them; without any, it can only see the point was mentioned.
          </p>
        )}

        {!full && (
          <form
            className='flex items-center gap-1.5'
            onSubmit={(e) => {
              e.preventDefault()
              addItem()
            }}
          >
            <span className='w-5 shrink-0 grid place-items-center text-white/35'><BiPlus className='w-4 h-4' /></span>
            <input
              ref={addRef}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus={autoFocus}
              className={FIELD}
              value={draft}
              maxLength={80}
              placeholder={items.length ? 'Add another point' : 'e.g. Q3 budget'}
              aria-label='Add a point'
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              type='submit'
              disabled={!draft.trim()}
              className='shrink-0 h-9 px-4 rounded-full bg-white/[0.08] font-montserrat text-[12px] font-semibold text-white hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-default transition-colors cursor-pointer'
            >
              Add
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
