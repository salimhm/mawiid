import { useEffect, useState } from 'react'
import { BiCheck, BiLockAlt } from 'react-icons/bi'
import { api } from '../../services/api'

// The room closes about 20 s after the last person leaves; the Clerk's last run follows. The page
// reads your agenda again meanwhile so the final states show.
const POLL_MS = 10000
const POLL_MAX = 12

// Your private agenda after the meeting (GET /anis/brief/private): each point with the state the
// server Clerk gave it from the transcript. Built from those states, not written by the model, and
// only you can read it, so nobody has to confirm it. Nothing shows when you had no private agenda
// (the host's agenda is in the meeting recap instead).
export default function AnisPrivateRecap({ roomCode }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    if (!roomCode)
      return
    let cancelled = false
    let polls = 0
    let timer
    const load = async () => {
      try {
        const next = await api.getAnisPrivateBrief(roomCode)
        if (cancelled)
          return
        setData(next)
        if (next?.items?.length && ++polls < POLL_MAX)
          timer = setTimeout(load, POLL_MS)
      } catch {
        if (!cancelled)
          setData(null)
      }
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [roomCode])

  const items = data?.items || []
  if (!items.length)
    return null
  const covered = items.filter((item) => item.room_agenda_item_state === 'covered')
  const open = items
    .filter((item) => item.room_agenda_item_state !== 'covered')
    .sort((a, b) => Number(b.room_agenda_item_critical) - Number(a.room_agenda_item_critical))

  return (
    <section aria-labelledby='anis-private-recap-title' className='w-full mt-6 rounded-[20px] border border-white/10 bg-white/[0.02] p-4 sm:p-5 text-left'>
      <div className='flex items-center gap-2'>
        <BiLockAlt className='w-4 h-4 text-white/45' aria-hidden='true' />
        <h2 id='anis-private-recap-title' className='font-montserrat text-[14px] font-semibold text-white'>
          Your private agenda
        </h2>
        <span className='ml-auto font-inter text-[12px] tabular-nums text-white/45'>
          {covered.length} of {items.length} covered
        </span>
      </div>
      <p className='mt-1 font-inter text-[12px] text-white/45'>
        Only you see this. Anis checked each point against what was said in the meeting.
      </p>
      {data.room_brief_goal && (
        <p className='mt-3 font-inter text-[12px] text-white/60'>
          <span className='text-white/35'>Goal · </span>{data.room_brief_goal}
        </p>
      )}
      <div className='mt-4 flex flex-col gap-4 font-inter text-[13px] text-white/85'>
        {open.length > 0 && (
          <div>
            <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Not covered</h3>
            <ul className='mt-1.5 flex flex-col gap-1'>
              {open.map((item) => (
                <li key={item.room_agenda_item_key} className='flex items-start gap-2.5'>
                  <span aria-hidden='true' className='mt-1.5 w-2 h-2 shrink-0 rounded-full bg-primary-red_accent' />
                  <span>
                    {item.room_agenda_item_title}
                    <span className='text-white/40'>
                      {item.room_agenda_item_critical ? ' · critical' : ''}
                      {item.room_agenda_item_state === 'touched' ? ' · only mentioned' : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {covered.length > 0 && (
          <div>
            <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Covered</h3>
            <ul className='mt-1.5 flex flex-col gap-1'>
              {covered.map((item) => (
                <li key={item.room_agenda_item_key} className='flex items-start gap-2.5'>
                  <span className='mt-0.5 w-4 h-4 shrink-0 grid place-items-center rounded-full bg-primary-blue_accent text-white'>
                    <BiCheck className='w-3 h-3' aria-hidden='true' />
                  </span>
                  <span>{item.room_agenda_item_title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
