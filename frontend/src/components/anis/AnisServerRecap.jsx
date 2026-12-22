import { useEffect, useState } from 'react'
import { BiCheck, BiX } from 'react-icons/bi'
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

const EDIT = 'w-full rounded-[10px] bg-white/[0.05] border border-transparent px-2.5 py-1.5 font-inter text-[13px] text-white/90 outline-none focus:border-white/25 focus:bg-white/[0.08]'

// Lines the host can reword or remove before confirming. The phrases behind a line stay with it.
function EditableLines({ title, lines, onChange }) {
  return (
    <div>
      <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>{title}</h3>
      <ul className='mt-1.5 flex flex-col gap-1.5'>
        {lines.map((line, index) => (
          <li key={index} className='flex items-start gap-1.5'>
            <textarea
              rows={2}
              maxLength={300}
              value={line.text}
              aria-label={`${title}, line ${index + 1}`}
              onChange={(event) => onChange(lines.map((entry, at) => (at === index ? { ...entry, text: event.target.value } : entry)))}
              className={`${EDIT} resize-y`}
            />
            <button
              type='button'
              aria-label={`Remove line ${index + 1} of ${title}`}
              onClick={() => onChange(lines.filter((_, at) => at !== index))}
              className='shrink-0 w-8 h-8 grid place-items-center rounded-full text-white/40 hover:text-white hover:bg-white/[0.08] cursor-pointer'
            >
              <BiX className='w-4 h-4' aria-hidden='true' />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// The recap Anis Scribe drafted from the saved transcript (GET /anis/recap). The host reviews
// it here and confirms or discards it; everyone else sees it once confirmed (red line 6).
export default function AnisServerRecap({ roomCode }) {
  const [data, setData] = useState(null)
  const [keep, setKeep] = useState({})
  // The host's edits of the proposed recap: { summary, decisions, action_items }.
  const [edit, setEdit] = useState(null)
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
        setEdit((prev) => (next.can_confirm && next.recap ? prev ?? { summary: next.recap.summary, decisions: next.recap.decisions, action_items: next.recap.action_items } : null))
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
  const editing = Boolean(data.can_confirm && data.recap && edit)
  const recap = editing ? { ...data.recap, ...edit } : data.recap
  const editItem = (key, patch) => setEdit((prev) => ({ ...prev, action_items: prev.action_items.map((item) => (item.key === key ? { ...item, ...patch } : item)) }))
  const speakers = recap ? recap.contributors.map((entry) => entry.roster_user_id) : []
  // An emptied line is a removed one; an emptied task has to be unticked, so it is not lost by accident.
  const emptyTask = editing && recap.action_items.some((item) => keep[item.key] && !item.text.trim())
  const name = (id) => (id === null || id === undefined ? null : data.people?.[String(id)] || `Member ${id}`)

  const decide = async (decision) => {
    setBusy(true)
    try {
      const body = { room_uid: roomCode, decision, recap_draft_version: data.recap_draft_version }
      if (decision === 'confirm') {
        const lines = (list) => list.filter((line) => line.text.trim()).map((line) => ({ text: line.text.trim(), span_ids: line.span_ids }))
        body.summary = lines(recap.summary)
        body.decisions = lines(recap.decisions)
        body.action_items = recap.action_items.map((item) => ({
          key: item.key,
          text: item.text.trim() || data.recap.action_items.find((entry) => entry.key === item.key).text,
          proposed_owner: item.proposed_owner,
          due: item.due,
          keep: Boolean(keep[item.key]),
        }))
      }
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
                ? 'Drafted by Anis. Correct it before you confirm: nothing is shared until you do.'
                : (!waiting && STOPPED_TEXT[data.status]) || STATUS_TEXT[data.status]}
          </p>
        </div>
      </div>

      {recap && (
        <div className='mt-4 flex flex-col gap-4 font-inter text-[13px] text-white/85'>
          {editing && recap.summary.length > 0 && <EditableLines title='Summary' lines={recap.summary} onChange={(summary) => setEdit((prev) => ({ ...prev, summary }))} />}
          {editing && recap.decisions.length > 0 && <EditableLines title='Decisions' lines={recap.decisions} onChange={(decisions) => setEdit((prev) => ({ ...prev, decisions }))} />}
          {!editing && recap.summary.length > 0 && (
            <div>
              <h3 className='font-montserrat text-[11px] font-semibold uppercase tracking-wide text-white/40'>Summary</h3>
              <ul className='mt-1.5 flex flex-col gap-1 list-disc pl-4'>
                {recap.summary.map((line, index) => <li key={index}>{line.text}</li>)}
              </ul>
            </div>
          )}
          {!editing && recap.decisions.length > 0 && (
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
                      {editing ? (
                        <span className={`flex-1 min-w-0 flex flex-col gap-1.5 ${keep[item.key] ? '' : 'opacity-40'}`}>
                          <textarea rows={2} maxLength={300} value={item.text} aria-label='Task' onChange={(event) => editItem(item.key, { text: event.target.value })} className={`${EDIT} resize-y`} />
                          <span className='flex flex-wrap items-center gap-2 text-[12px] text-white/50'>
                            <label className='flex items-center gap-1.5'>
                              Owner
                              <select
                                value={item.proposed_owner ?? ''}
                                onChange={(event) => editItem(item.key, { proposed_owner: event.target.value ? Number(event.target.value) : null })}
                                className='h-8 rounded-[10px] bg-[#1c1c1f] border border-white/10 px-2 text-white/85 cursor-pointer'
                              >
                                <option value=''>No owner</option>
                                {[...new Set([...speakers, item.proposed_owner, data.recap.action_items.find((entry) => entry.key === item.key).proposed_owner].filter((id) => id !== null))].map((id) => (
                                  <option key={id} value={id}>{name(id)}</option>
                                ))}
                              </select>
                            </label>
                            {item.due && <span>Due {item.due}</span>}
                          </span>
                        </span>
                      ) : (
                        <span className='flex-1 min-w-0'>
                          {item.text}
                          <span className='text-white/40'>
                            {name(item.proposed_owner) ? ` · ${name(item.proposed_owner)}` : ' · no owner yet'}
                            {item.due ? ` · ${item.due}` : ''}
                          </span>
                        </span>
                      )}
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
            disabled={busy || emptyTask}
            title={emptyTask ? 'Write the task, or untick it' : undefined}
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
