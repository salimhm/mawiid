import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../../services/api'
import { notify } from '../../services/notifications'
import dark_logo from '../../assets/logo/mawiid_logo_dark_header.png'

const RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
}

const FEEDBACK_TAGS = [
  'Audio quality',
  'Video quality',
  'Connection stability',
  'Live translation',
  'Screen sharing',
  'Easy to use',
]

export default function MeetEndedPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { roomCode, mediaState, reason } = location.state || {}

  const [rating, setRating] = useState(0)
  const [hoveredRating, setHoveredRating] = useState(0)
  const [selectedTags, setSelectedTags] = useState([])
  const [comment, setComment] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [rejoining, setRejoining] = useState(false)
  const [roomUnavailable, setRoomUnavailable] = useState(reason === 'ended')

  const activeRating = hoveredRating || rating
  const canRejoin = Boolean(roomCode) && !roomUnavailable

  const toggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    )
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!rating && selectedTags.length === 0 && !comment.trim()) {
      notify.warning('Please select a rating or share a comment before submitting.')
      return
    }
    setSubmitted(true)
    notify.success('Thank you for your feedback!')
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
    <div className='relative min-h-screen min-h-[100dvh] w-full flex flex-col bg-primary-black overflow-x-hidden'>
      <h1 className='absolute top-2 sm:top-6 lg:top-8 w-full text-center text-5xl sm:text-7xl md:text-[110px] lg:text-[160px] xl:text-[200px] font-bold text-white/20 select-none pointer-events-none leading-none tracking-wider'>
        MAWIID
      </h1>

      <header className='relative z-10 h-16 px-4 sm:px-8 flex items-center justify-between'>
        <button
          type='button'
          onClick={() => navigate('/')}
          className='cursor-pointer focus:outline-none'
          aria-label='Go to Mawiid home'
        >
          <img src={dark_logo} alt='Mawiid' className='h-8 sm:h-10 w-auto' />
        </button>
      </header>

      <main className='relative z-10 flex-1 flex items-center justify-center px-4 py-8 sm:py-12'>
        <div className='w-full max-w-[480px] flex flex-col gap-5 rounded-[20px] bg-overlay-white_10 border border-white/10 backdrop-blur-xl p-6 sm:p-8'>
          <div className='flex flex-col gap-1.5 text-center'>
            <h2 className='text-primary-white font-montserrat font-bold text-xl sm:text-2xl'>
              {reason === 'ended' ? 'The mawiid has ended' : 'You left the mawiid'}
            </h2>
            <p className='text-primary-white/70 font-inter text-xs sm:text-sm leading-relaxed'>
              {roomUnavailable
                ? 'This meeting is no longer active. Share how your experience went.'
                : 'How was your mawiid experience? Your feedback helps us improve.'}
            </p>
          </div>

          {submitted ? (
            <div className='flex flex-col items-center gap-3 py-4'>
              <div className='w-14 h-14 rounded-full bg-green-500/20 flex items-center justify-center'>
                <svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 24 24' fill='none' stroke='#22c55e' strokeWidth='2.5' strokeLinecap='round' strokeLinejoin='round'>
                  <polyline points='20 6 9 17 4 12' />
                </svg>
              </div>
              <h3 className='text-primary-white font-montserrat font-bold text-lg text-center'>
                Feedback received
              </h3>
              <p className='text-primary-white/70 font-inter text-xs sm:text-sm text-center'>
                Thank you for helping us make Mawiid better.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className='flex flex-col gap-4' noValidate>
              <div className='flex flex-col gap-1.5'>
                <div className='flex items-center justify-between'>
                  <span className='text-primary-white/80 font-inter text-xs'>Rate your experience</span>
                  {activeRating > 0 && (
                    <span className='text-primary-blue_accent font-montserrat font-semibold text-xs'>
                      {RATING_LABELS[activeRating]}
                    </span>
                  )}
                </div>
                <div
                  className='flex items-center justify-center gap-2 sm:gap-3 h-[54px] rounded-[12px] border border-primary-white/30 bg-overlay-black_30 px-4'
                  onMouseLeave={() => setHoveredRating(0)}
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = star <= activeRating
                    return (
                      <button
                        key={star}
                        type='button'
                        onClick={() => setRating(star)}
                        onMouseEnter={() => setHoveredRating(star)}
                        aria-label={`Rate ${star} out of 5`}
                        className={`p-1 transition-transform duration-150 hover:scale-110 active:scale-95 cursor-pointer ${filled ? 'text-amber-400' : 'text-primary-white/30 hover:text-primary-white/60'}`}
                      >
                        <svg xmlns='http://www.w3.org/2000/svg' width='26' height='26' viewBox='0 0 24 24' fill={filled ? 'currentColor' : 'none'} stroke='currentColor' strokeWidth='1.75' strokeLinecap='round' strokeLinejoin='round'>
                          <path d='M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z' />
                        </svg>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className='flex flex-col gap-1.5'>
                <span className='text-primary-white/80 font-inter text-xs'>What stood out?</span>
                <div className='flex flex-wrap gap-2'>
                  {FEEDBACK_TAGS.map((tag) => {
                    const selected = selectedTags.includes(tag)
                    return (
                      <button
                        key={tag}
                        type='button'
                        onClick={() => toggleTag(tag)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-montserrat font-medium border transition-all cursor-pointer ${selected
                          ? 'bg-primary-blue_accent border-primary-blue_accent text-primary-white'
                          : 'bg-overlay-black_30 border-primary-white/25 text-primary-white/75 hover:border-primary-white/60 hover:text-primary-white'}`}
                      >
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className='flex flex-col gap-1.5'>
                <span className='text-primary-white/80 font-inter text-xs'>Additional comments (optional)</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder='Share any issues or suggestions…'
                  className='w-full rounded-[12px] border border-primary-white/70 bg-transparent px-4 py-3 text-primary-white font-montserrat text-sm outline-none placeholder:text-primary-white/40 focus:border-primary-blue_accent transition-colors resize-none'
                />
              </label>

              <button
                type='submit'
                className='w-full h-[48px] rounded-full bg-primary-blue_accent hover:bg-primary-blue_accent/80 text-primary-white font-montserrat font-bold text-sm sm:text-base transition-all duration-200 cursor-pointer'
              >
                Submit feedback
              </button>
            </form>
          )}

          <div className='pt-3 border-t border-white/10 flex flex-col sm:flex-row gap-3'>
            {canRejoin && (
              <button
                type='button'
                onClick={handleRejoin}
                disabled={rejoining}
                className='flex-1 h-[48px] rounded-full border border-primary-white/50 hover:bg-overlay-white_10 text-primary-white font-montserrat font-semibold text-sm sm:text-base transition-all duration-200 cursor-pointer disabled:bg-secondary-dark_gray disabled:text-[#A4A4A4] disabled:cursor-wait'
              >
                {rejoining ? 'Checking…' : 'Rejoin mawiid'}
              </button>
            )}
            <button
              type='button'
              onClick={() => navigate('/')}
              className={`flex-1 h-[48px] rounded-full font-montserrat font-bold text-sm sm:text-base transition-all duration-200 cursor-pointer ${submitted && !canRejoin
                ? 'bg-primary-blue_accent hover:bg-primary-blue_accent/80 text-primary-white'
                : 'border border-primary-white/30 hover:bg-overlay-white_10 text-primary-white/85 hover:text-primary-white'}`}
            >
              Back to home
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
