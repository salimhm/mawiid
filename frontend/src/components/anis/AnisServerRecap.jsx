import { useEffect, useState } from 'react'
import { BiCheck } from 'react-icons/bi'
import AnisMark from './AnisMark'
import { api, errorMessage } from '../../services/api'
import { notify } from '../../services/notifications'

// The room closes about 20 s after the last person leaves and Scribe drafts within seconds to a
// minute; the page checks every 5 s meanwhile (at most POLL_MAX times).
const POLL_MS = 5000
const POLL_MAX = 60

// While the page is still checking (waiting) and once it has stopped. 'none' means the room is
// still open: it closes about 20 s after the last person leaves. 'pending' that never ends means
// Scribe had nothing to draft (no captions, so no transcript) or the model failed.
const STATUS_TEXT = {
  none: 'Anis writes the recap once everyone has left the meeting. This updates by itself, and the recap stays in My meetings.',
  pending: 'Anis is writing the recap from the meeting transcript… This takes a few seconds.',
  draft: 'The host is reviewing the recap Anis drafted.',
  discarded: 'The host discarded the recap.',
}
const STOPPED_TEXT = {
  none: 'The meeting is still going. Anis writes the recap once everyone has left.',
  pending: 'Anis could not write a recap for this meeting. Captions may have been off, so nothing was transcribed.',
}

// The recap Anis Scribe drafted from the saved transcript (GET /anis/recap). The host reviews
// it here and confirms or discards it; everyone else sees it once confirmed (red line 6).
export default function AnisServerRecap({ roomCode }) {
  const [data, setData] = useState(null)
  const [keep, setKeep] = useState({})
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(true)

  useEffect(() => {
    if (!roomCode)
      return
    let cancelled = false
    let polls = 0
    let timer
    const load = async () => {
      try {
        const next = await api.getAnisRecap(roomCode)
        if (cancelled)
          return
        setData(next)
        setKeep((prev) => Object.fromEntries((next.recap?.action_items || []).map((item) => [item.key, prev[item.key] ?? item.status !== 'discarded'])))
        // 'none' right after leaving: the room closes about 20 s after the last person leaves
        // (LiveKit departureTimeout), then Scribe drafts. Members keep checking while the host
        // reviews the draft: the recap is theirs to read as soon as it is confirmed.
        const again = next.status === 'none' || next.status === 'pending' || (next.status === 'draft' && !next.can_confirm)
        if (again && ++polls < POLL_MAX)
          timer = setTimeout(load, POLL_MS)
        else
          setWaiting(false)
      } catch {
        // No recap to show (not signed in, not a member, or the backend is away).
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

  if (!data)
    return null
  const recap = data.recap
  const name = (id) => (id === null || id === undefined ? null : data.people?.[String(id)] || `Member ${id}`)

  const decide = async (decision) => {
    setBusy(true)
    try {
      const body = { room_uid: roomCode, decision, recap_draft_version: data.recap_draft_version }
      if (decision === 'confirm')
        body.action_items = recap.action_items.map((item) => ({ key: item.key, text: item.text, proposed_owner: item.proposed_owner, due: item.due, keep: Boolean(keep[item.key]) }))
      setData(await api.confirmAnisRecap(body))
      notify.success(decision === 'confirm' ? 'Recap confirmed.' : 'Recap discarded.')
    } catch (error) {
      notify.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  // Export only exists for a confirmed recap (red line: the host confirms before export).
  const exportRecap = async () => {
    setBusy(true)
    try {
      const { file_name, markdown } = await api.exportAnisRecap(roomCode)
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = file_name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      notify.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby='anis-server-recap-title' className='w-full mt-10 rounded-[20px] border border-white/10 bg-white/[0.02] p-4 sm:p-5 text-left'>
      <div className='flex items-center gap-3'>
        <AnisMark size={32} live={waiting && (data.status === 'none' || data.status === 'pending')} />
        <div className='flex-1 min-w-0'>
          <h2 id='anis-server-recap-title' className='font-montserrat text-[14px] font-semibold text-white'>
            Meeting recap{data.status === 'draft' && data.can_confirm ? ' · proposed' : ''}
          </h2>
          <p aria-live='polite' className='font-inter text-[12px] text-white/45'>
            {data.status === 'confirmed'
              ? 'Confirmed by the host'
              : data.can_confirm
                ? 'Drafted by Anis. Check it before you confirm: nothing is shared until you do.'
                : (!waiting && STOPPED_TEXT[data.status]) || STATUS_TEXT[data.status]}
          </p>
        </div>
      </div>

      {recap && (
        <div className='mt-4 flex flex-col gap-4 font-inter text-[13px] text-white/85'>
          {recap.summary.length > 0 && (
            <div>
              <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Summary</h3>
              <ul className='mt-1.5 flex flex-col gap-1 list-disc pl-4'>
                {recap.summary.map((line, index) => <li key={index}>{line.text}</li>)}
              </ul>
            </div>
          )}
          {recap.decisions.length > 0 && (
            <div>
              <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Decisions</h3>
              <ul className='mt-1.5 flex flex-col gap-1 list-disc pl-4'>
                {recap.decisions.map((line, index) => <li key={index}>{line.text}</li>)}
              </ul>
            </div>
          )}
          {recap.action_items.length > 0 && (
            <div>
              <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Action items</h3>
              <ul className='mt-1.5 flex flex-col gap-1.5'>
                {recap.action_items
                  .filter((item) => data.can_confirm || item.status !== 'discarded')
                  .map((item) => (
                    <li key={item.key} className='flex items-start gap-2.5'>
                      {data.can_confirm ? (
                        <input
                          type='checkbox'
                          checked={Boolean(keep[item.key])}
                          onChange={(event) => setKeep((prev) => ({ ...prev, [item.key]: event.target.checked }))}
                          aria-label={`Keep: ${item.text}`}
                          className='mt-0.5 w-4 h-4 accent-white cursor-pointer'
                        />
                      ) : (
                        <span className='mt-0.5 w-4 h-4 shrink-0 grid place-items-center rounded-full bg-primary-blue_accent text-white'><BiCheck className='w-3 h-3' /></span>
                      )}
                      <span className={`flex-1 min-w-0 ${data.can_confirm && !keep[item.key] ? 'text-white/35 line-through' : ''}`}>
                        {item.text}
                        <span className='text-white/40'>
                          {name(item.proposed_owner) ? ` · ${name(item.proposed_owner)}` : ' · no owner yet'}
                          {item.due ? ` · ${item.due}` : ''}
                        </span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          {data.can_confirm && recap.dropped_lines > 0 && (
            <p className='text-[12px] text-amber-300/80'>
              {recap.dropped_lines} line{recap.dropped_lines === 1 ? '' : 's'} left out: nothing said in the meeting backs {recap.dropped_lines === 1 ? 'it' : 'them'}.
            </p>
          )}
          {recap.uncovered_goals.length > 0 && (
            <p className='rounded-[12px] bg-primary-red_accent/[0.08] px-3 py-2.5 text-[12px] leading-relaxed text-white/75'>
              Not covered: {recap.uncovered_goals.map((goal) => `“${goal.title}”`).join(', ')}
            </p>
          )}
          {recap.contributors.length > 0 && (
            <p className='text-[11px] text-white/40'>Spoke: {recap.contributors.map((entry) => name(entry.roster_user_id)).join(', ')}</p>
          )}
        </div>
      )}

      {data.status === 'confirmed' && recap && (
        <div className='mt-5'>
          <button
            type='button'
            disabled={busy}
            onClick={exportRecap}
            className='h-10 px-5 rounded-full border border-white/20 text-white font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08] disabled:opacity-50'
          >
            Export as Markdown
          </button>
        </div>
      )}

      {data.can_confirm && (
        <div className='mt-5 flex flex-col sm:flex-row gap-2'>
          <button
            type='button'
            disabled={busy}
            onClick={() => decide('confirm')}
            className='h-10 px-5 rounded-full bg-white text-black font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/90 disabled:opacity-50'
          >
            Confirm recap
          </button>
          <button
            type='button'
            disabled={busy}
            onClick={() => decide('discard')}
            className='h-10 px-5 rounded-full border border-white/20 text-white font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08] disabled:opacity-50'
          >
            Discard
          </button>
        </div>
      )}
    </section>
  )
}
