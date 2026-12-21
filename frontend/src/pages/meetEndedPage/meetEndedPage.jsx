import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../../services/api'
import { notify } from '../../services/notifications'
import dark_logo from '../../assets/logo/mawiid_logo_dark_header.png'
import AnisRecap from '../../components/anis/AnisRecap'
import AnisServerRecap from '../../components/anis/AnisServerRecap'
import AnisPrivateRecap from '../../components/anis/AnisPrivateRecap'

const RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
}

// Values match enum_feedback_tag in apps/backend/src/lib/enum.lib.ts
const FEEDBACK_TAGS = [
  { value: 'audio_quality', label: 'Audio quality' },
  { value: 'video_quality', label: 'Video quality' },
  { value: 'connection_stability', label: 'Connection stability' },
  { value: 'live_translation', label: 'Live translation' },
  { value: 'screen_sharing', label: 'Screen sharing' },
  { value: 'easy_to_use', label: 'Easy to use' },
]

// The five bars of the "w" in the Mawiid logo, in px: height, and offset from the baseline.
const WAVE_BARS = [
  { height: 148, bottom: 0 },
  { height: 66, bottom: 20 },
  { height: 66, bottom: 51 },
  { height: 66, bottom: 20 },
  { height: 148, bottom: 0 },
]
const WAVE_PITCH = 44
const WAVE_HEIGHT = 176
const DOT_SIZE = 17
const DOT_GAP = 9

const PRIMARY_BUTTON = 'border-primary-blue_accent bg-primary-blue_accent hover:bg-primary-blue_accent/80 text-primary-white'
const OUTLINE_BUTTON = 'border-primary-white/30 hover:bg-overlay-white_10 text-primary-white/85 hover:text-primary-white'
const BUTTON = 'h-[48px] rounded-full border font-montserrat font-bold text-sm sm:text-base transition-colors duration-200 cursor-pointer motion-reduce:transition-none'

// The logo's wave as a 1 to 5 rating. The bar under the red dot is the rating.
function WaveRating({ value, onChange, locked }) {
  const [hovered, setHovered] = useState(0)
  const active = (!locked && hovered) || value
  const dotBar = WAVE_BARS[(active || 1) - 1]
  const dotX = ((active || 1) - 1) * WAVE_PITCH + (WAVE_PITCH - DOT_SIZE) / 2
  const dotY = -(dotBar.bottom + dotBar.height + DOT_GAP)

  return (
    <div className='flex flex-col items-center gap-5'>
      <div
        role='radiogroup'
        aria-label='How was it?'
        className='relative flex'
        style={{ height: WAVE_HEIGHT }}
        onPointerLeave={() => setHovered(0)}
      >
        {WAVE_BARS.map(({ height, bottom }, i) => {
          const step = i + 1
          return (
            <label
              key={step}
              className={`relative rounded-[12px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary-blue_accent ${locked ? '' : 'cursor-pointer'}`}
              style={{ width: WAVE_PITCH }}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(step)}
            >
              <input
                type='radio'
                disabled={locked}
                name='rating'
                className='sr-only'
                value={step}
                checked={value === step}
                onChange={() => onChange(step)}
                aria-label={`${step} out of 5, ${RATING_LABELS[step]}`}
              />
              <span
                className={`absolute inset-x-[9px] rounded-full transition-colors duration-200 motion-reduce:transition-none ${locked ? 'wave-ripple' : 'wave-settle'} ${step <= active ? 'bg-primary-white' : 'bg-primary-white/20'}`}
                style={{ height, bottom, animationDelay: `${i * 90}ms` }}
              />
            </label>
          )
        })}
        <span
          aria-hidden='true'
          className={`absolute left-0 bottom-0 rounded-full bg-primary-red_accent pointer-events-none transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none ${active ? 'opacity-100' : 'opacity-0'}`}
          style={{ width: DOT_SIZE, height: DOT_SIZE, transform: `translate(${dotX}px, ${dotY}px)` }}
        />
      </div>
      {!locked && (
        <p aria-hidden='true' className={`font-inter text-sm sm:text-base ${active ? 'text-primary-white' : 'text-primary-white/60'}`}>
          {RATING_LABELS[active] || 'How was it?'}
        </p>
      )}
    </div>
  )
}

export default function MeetEndedPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { roomCode, mediaState, reason } = location.state || {}

  const [rating, setRating] = useState(0)
  const [selectedTags, setSelectedTags] = useState([])
  const [comment, setComment] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [sending, setSending] = useState(false)
  const [rejoining, setRejoining] = useState(false)
  const [roomUnavailable, setRoomUnavailable] = useState(reason === 'ended')
  const thanksRef = useRef(null)

  const canRejoin = Boolean(roomCode) && !roomUnavailable
  const formOpen = rating > 0 && !submitted
  // One blue button at a time: send, then rejoin, then home.
  const rejoinStyle = formOpen ? OUTLINE_BUTTON : PRIMARY_BUTTON
  const homeStyle = formOpen || canRejoin ? OUTLINE_BUTTON : PRIMARY_BUTTON

  useEffect(() => {
    if (submitted)
      thanksRef.current?.focus()
  }, [submitted])

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    )
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    // Enter on an unrated wave still submits the form.
    if (!rating || sending) return
    setSending(true)
    try {
      await api.createFeedback({
        feedback_rating: rating,
        feedback_tags: selectedTags,
        feedback_comment: comment.trim() || undefined,
        room_uid: roomCode || undefined,
      })
      setSubmitted(true)
    } catch (err) {
      notify.error(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  const handleRejoin = async () => {
    if (!roomCode || rejoining) return
    setRejoining(true)
    try {
      await api.joinRoom(roomCode)
      navigate(`/meet/${roomCode}`, { state: { mediaState } })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'room-waiting') {
        navigate(`/meet/${roomCode}`, { state: { mediaState } })
        return
      }
      if (err instanceof ApiError && (err.code === 'room-not-found' || err.code === 'room-closed')) {
        setRoomUnavailable(true)
        notify.info('This meeting has already ended and can no longer be rejoined.')
      } else {
        notify.error(errorMessage(err))
      }
      setRejoining(false)
    }
  }

  return (
    <div className='min-h-screen min-h-[100dvh] w-full flex flex-col bg-primary-black overflow-x-hidden'>
      <header className='h-14 sm:h-16 px-3 sm:px-5 flex items-center'>
        <button
          type='button'
          onClick={() => navigate('/')}
          className='cursor-pointer'
          aria-label='Go to Mawiid home'
        >
          <img src={dark_logo} alt='' className='h-7 sm:h-8 md:h-10 lg:h-12 w-auto' />
        </button>
      </header>

      <main className='flex-1 flex items-center justify-center px-4 py-8'>
        <div className='w-full max-w-[420px] flex flex-col items-center'>
          <h1 className='text-primary-white font-montserrat font-bold text-2xl sm:text-3xl text-center'>
            {roomUnavailable ? 'The mawiid has ended' : 'You left the mawiid'}
          </h1>

          <form onSubmit={handleSubmit} className='w-full mt-8 sm:mt-10' noValidate>
            <WaveRating value={rating} onChange={setRating} locked={submitted || sending} />

            {submitted && (
              <p
                ref={thanksRef}
                tabIndex={-1}
                role='status'
                className='mt-5 text-center text-primary-white font-inter text-sm sm:text-base outline-none'
              >
                Thank you for helping us make Mawiid better.
              </p>
            )}

            <div
              inert={!formOpen}
              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${formOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
            >
              <div className='min-h-0 overflow-hidden'>
                <div className='flex flex-col gap-5 pt-8 px-1 pb-1'>
                  <div role='group' aria-label='What stood out?' className='flex flex-wrap justify-center gap-2'>
                    {FEEDBACK_TAGS.map(({ value, label }) => {
                      const selected = selectedTags.includes(value)
                      return (
                        <button
                          key={value}
                          type='button'
                          aria-pressed={selected}
                          onClick={() => toggleTag(value)}
                          className={`px-3.5 py-2 rounded-full text-xs font-montserrat font-medium border transition-colors cursor-pointer motion-reduce:transition-none ${selected
                            ? 'bg-primary-white border-primary-white text-primary-black'
                            : 'border-primary-white/25 text-primary-white/75 hover:border-primary-white/60 hover:text-primary-white'}`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    aria-label='Additional comments (optional)'
                    placeholder='Anything to add? (optional)'
                    className='w-full rounded-[12px] border border-primary-white/30 bg-transparent px-4 py-3 text-primary-white font-montserrat text-sm outline-none placeholder:text-primary-white/50 focus:border-primary-blue_accent transition-colors resize-none motion-reduce:transition-none'
                  />
                  <button
                    type='submit'
                    disabled={sending}
                    className={`w-full ${BUTTON} ${PRIMARY_BUTTON} disabled:border-secondary-dark_gray disabled:bg-secondary-dark_gray disabled:text-[#A4A4A4] disabled:cursor-wait`}
                  >
                    {sending ? 'Sending…' : 'Send feedback'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          <div className={`w-full px-1 flex flex-col sm:flex-row gap-3 transition-[margin] duration-300 motion-reduce:transition-none ${formOpen ? 'mt-3' : 'mt-10'}`}>
            {canRejoin && (
              <button
                type='button'
                onClick={handleRejoin}
                disabled={rejoining}
                className={`w-full sm:flex-1 ${BUTTON} ${rejoinStyle} disabled:border-secondary-dark_gray disabled:bg-secondary-dark_gray disabled:text-[#A4A4A4] disabled:cursor-wait`}
              >
                {rejoining ? 'Checking…' : 'Rejoin mawiid'}
              </button>
            )}
            <button
              type='button'
              onClick={() => navigate('/')}
              className={`w-full sm:flex-1 ${BUTTON} ${homeStyle}`}
            >
              Back to home
            </button>
          </div>
          <button
            type='button'
            onClick={() => navigate('/meetings')}
            className='mt-4 font-inter text-[13px] text-primary-white/60 hover:text-primary-white underline-offset-4 hover:underline cursor-pointer'
          >
            No need to wait here: the recap stays in My meetings
          </button>

          <AnisServerRecap roomCode={roomCode} />
          <AnisPrivateRecap roomCode={roomCode} />
          <AnisRecap roomCode={roomCode} />
        </div>
      </main>
    </div>
  )
}
