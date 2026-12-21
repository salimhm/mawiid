import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BiChevronDown, BiLockAlt } from 'react-icons/bi'
import { api, errorMessage } from '../../services/api'
import AnisServerRecap from '../../components/anis/AnisServerRecap'
import AnisPrivateRecap from '../../components/anis/AnisPrivateRecap'

const TAKE = 20

// What GET /anis/meetings says about the recap, for this user.
function recapLabel(meeting) {
  switch (meeting.recap_status) {
    case 'confirmed':
      return { text: 'Recap ready', tone: 'ready' }
    case 'draft':
      return meeting.can_confirm ? { text: 'Your review needed', tone: 'action' } : { text: 'Waiting for the host', tone: 'wait' }
    case 'pending':
      return { text: 'Anis is writing the recap', tone: 'wait' }
    case 'discarded':
      return { text: 'Recap discarded', tone: 'muted' }
    default:
      return meeting.room_status === 'closed' ? { text: 'No recap', tone: 'muted' } : { text: 'Meeting still going', tone: 'wait' }
  }
}

const TONE = {
  ready: 'bg-primary-blue_accent/20 text-[#9fb0ff] border-primary-blue_accent/40',
  action: 'bg-primary-red_accent/15 text-[#ff9b9b] border-primary-red_accent/40',
  wait: 'bg-white/[0.06] text-white/70 border-white/15',
  muted: 'bg-transparent text-white/40 border-white/10',
}

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function MeetingRow({ meeting, open, onToggle }) {
  const label = recapLabel(meeting)
  const when = meeting.room_started_at || meeting.visited_at
  const panelId = `meeting-${meeting.room_uid}`
  return (
    <li className='rounded-[20px] border border-white/10 bg-white/[0.02]'>
      <button
        type='button'
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className='w-full flex items-center gap-3 px-4 py-3.5 sm:px-5 text-left cursor-pointer rounded-[20px] hover:bg-white/[0.03] transition-colors motion-reduce:transition-none'
      >
        <span className='flex-1 min-w-0'>
          <span className='block font-montserrat text-[14px] font-semibold text-white truncate'>{meeting.room_title}</span>
          <span className='block font-inter text-[12px] text-white/45'>
            {DATE.format(new Date(when))}
            {meeting.room_member_role === 'host' ? ' · you hosted' : ''}
            {meeting.private_agenda && (
              <span className='inline-flex items-center gap-1'>
                {' · '}
                <BiLockAlt className='w-3 h-3' aria-hidden='true' />
                <span>your agenda {meeting.private_agenda.covered}/{meeting.private_agenda.total}</span>
              </span>
            )}
          </span>
        </span>
        <span className={`hidden sm:inline-flex shrink-0 items-center h-7 px-3 rounded-full border font-inter text-[11px] ${TONE[label.tone]}`}>
          {label.text}
        </span>
        <BiChevronDown aria-hidden='true' className={`w-5 h-5 shrink-0 text-white/50 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      <p className={`sm:hidden px-4 -mt-1.5 pb-3 font-inter text-[11px] ${TONE[label.tone].split(' ').find((name) => name.startsWith('text-'))}`}>{label.text}</p>
      {open && (
        <div id={panelId} className='px-4 pb-5 sm:px-5 -mt-6'>
          <AnisServerRecap roomCode={meeting.room_uid} />
          <AnisPrivateRecap roomCode={meeting.room_uid} />
          {meeting.expires_at && (
            <p className='mt-8 font-inter text-[12px] text-white/50'>
              Available until {DAY.format(new Date(meeting.expires_at))}. The meeting and its recap are deleted after that.
            </p>
          )}
        </div>
      )}
    </li>
  )
}

// The meetings you joined, newest first, with their recap (GET /anis/meetings). Open one to read
// its recap, confirm it if you hosted it, or export it once the host confirmed it; participants
// also see their own private agenda there.
export default function MyMeetingsPage() {
  const navigate = useNavigate()
  const [meetings, setMeetings] = useState([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  const load = useCallback(async (next) => {
    setLoading(true)
    setError('')
    try {
      const rows = await api.getMyMeetings(next, TAKE)
      setMeetings((previous) => (next === 1 ? rows : [...previous, ...rows.filter((row) => !previous.some((seen) => seen.room_uid === row.room_uid))]))
      setPage(next)
      setMore(rows.length === TAKE)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(1)
  }, [load])

  return (
    <div className='min-h-screen min-h-[100dvh] w-full bg-primary-black overflow-x-hidden'>
      <main className='mx-auto w-full max-w-[760px] px-4 py-8 sm:py-12'>
        <div className='flex items-center gap-3'>
          <h1 className='flex-1 font-montserrat text-2xl sm:text-3xl font-bold text-white'>My meetings</h1>
          <button
            type='button'
            onClick={() => load(1)}
            disabled={loading}
            className='h-10 px-4 rounded-full border border-white/20 text-white/85 font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-wait'
          >
            Refresh
          </button>
          <button
            type='button'
            onClick={() => navigate('/')}
            className='h-10 px-4 rounded-full border border-white/20 text-white/85 font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08]'
          >
            Home
          </button>
        </div>
        <p className='mt-2 font-inter text-[13px] text-white/50'>
          Meetings you joined, newest first. A recap appears once everyone has left and the host has confirmed it.
        </p>

        {error && (
          <p role='alert' className='mt-6 font-inter text-sm text-red-400'>{error}</p>
        )}

        {!loading && !error && meetings.length === 0 && (
          <p className='mt-10 text-center font-inter text-sm text-white/50'>
            No meetings yet. Meetings you join from now on appear here.
          </p>
        )}

        <ul className='mt-6 flex flex-col gap-3'>
          {meetings.map((meeting) => (
            <MeetingRow
              key={meeting.room_uid}
              meeting={meeting}
              open={open === meeting.room_uid}
              onToggle={() => setOpen((current) => (current === meeting.room_uid ? null : meeting.room_uid))}
            />
          ))}
        </ul>

        {loading && <p aria-live='polite' className='mt-6 text-center font-inter text-sm text-white/50'>Loading…</p>}

        {more && !loading && (
          <div className='mt-6 flex justify-center'>
            <button
              type='button'
              onClick={() => load(page + 1)}
              className='h-10 px-5 rounded-full border border-white/20 text-white font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08]'
            >
              Show older meetings
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
