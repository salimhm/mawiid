import { useEffect, useRef } from 'react'
import { BiSolidHand, BiSolidMicrophoneOff } from 'react-icons/bi'
import { NEUTRAL_COLOR } from '../../../lib/participantColor'

function initials(name = '') {
  return name
    .replace(/\s*\(You\)\s*/i, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase() || 'M'
}

const languageCodes = {
  en: 'English',
  ar: 'Arabic',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  r: 'Russian',
  'ar-MA': 'Arabic (Moroccan)',
  'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
}

export default function ParticipantTile({
  name,
  stream,
  isCamOn,
  isMicOn,
  handRaised,
  isSpeaking = false,
  isLocal = false,
  color,
  // A small tile, in the strip beside a shared screen.
  compact = false,
  language,
}) {
  const videoElement = useRef(null)
  const showVideo = Boolean(stream && isCamOn)
  const palette = color || NEUTRAL_COLOR
  const displayName = name.replace(/\s*\(You\)\s*/gi, '').trim() || (isLocal ? 'You' : 'Guest')
  const languageName = languageCodes[language] || language

  useEffect(() => {
    const video = videoElement.current
    if (!video) return

    video.srcObject = showVideo ? stream : null

    return () => {
      video.srcObject = null
    }
  }, [stream, showVideo])

  // Everything on the tile is sized from the tile itself (container query units), not from the
  // window: the same tile is big with two people and small with twenty. The labels sit over the
  // tile, in its corners, so the avatar stays in the middle whatever is shown.
  const pill = 'absolute z-10 truncate rounded-full bg-black/[0.32] backdrop-blur-[12px] font-montserrat font-semibold px-2 py-0.5 text-[11px] @[240px]:px-3 @[240px]:py-1.5 @[240px]:text-xs @[400px]:px-[18px] @[400px]:py-[9px] @[400px]:text-sm'
  const icon = 'w-4 h-4 @[240px]:w-6 @[240px]:h-6 @[400px]:w-8 @[400px]:h-8'

  return (
    <section
      className={`relative isolate w-full h-full min-w-0 overflow-hidden text-white ${compact ? 'rounded-xl' : 'rounded-xl md:rounded-2xl'}`}
      style={{
        containerType: 'size',
        background: `radial-gradient(ellipse at 50% 34%, rgba(255,255,255,0.13), transparent 45%), linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.72) 100%), ${palette.background}`,
      }}
      aria-label={[displayName, isLocal && 'you', !isMicOn && 'muted', handRaised && 'hand raised'].filter(Boolean).join(', ')}
    >
      {/* Speaking: an outline in the person's color, drawn over the video. */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 rounded-[inherit] transition-opacity duration-200 ${isSpeaking ? 'opacity-100' : 'opacity-0'}`}
        style={{ boxShadow: `inset 0 0 0 ${compact ? 2 : 3}px ${palette.text}` }}
        aria-hidden="true"
      />

      {showVideo ? (
        <video
          ref={videoElement}
          autoPlay
          playsInline
          muted={isLocal}
          className="absolute inset-0 w-full h-full object-cover bg-neutral-900"
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <div className="relative">
            {/* Ripples behind the avatar while this person speaks (index.css, .speaking-rings). */}
            <div
              className={`speaking-rings ${isSpeaking ? 'is-speaking' : ''}`}
              style={{ '--ring-color': palette.text }}
              aria-hidden="true"
            >
              <span />
              <span />
              <span />
            </div>
            <div
              className="relative grid aspect-square place-items-center rounded-full text-white font-montserrat font-semibold leading-none shadow-[inset_0_0_30px_rgba(255,255,255,0.08)]"
              style={{
                width: 'clamp(36px, 38cqmin, 168px)',
                fontSize: 'clamp(13px, 13cqmin, 56px)',
                border: `1px solid ${palette.text}`,
                background: `radial-gradient(circle at 35% 25%, color-mix(in srgb, ${palette.text} 30%, transparent), color-mix(in srgb, ${palette.text} 8%, transparent) 54%, rgba(0,0,0,0.18))`,
              }}
              aria-hidden="true"
            >
              {initials(name)}
            </div>
          </div>
        </div>
      )}

      {/* Keeps the labels readable over a bright camera picture. */}
      <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(180deg,rgba(0,0,0,0.22)_0%,transparent_28%,transparent_55%,rgba(0,0,0,0.82)_100%)]" aria-hidden="true" />

      <span className={`${pill} left-2 top-2 max-w-[calc(100%-16px)] @[240px]:left-3 @[240px]:top-3 @[240px]:max-w-[52%] @[400px]:left-5 @[400px]:top-5`} dir="auto">
        {displayName}
        {isLocal && displayName !== 'You' && ' (You)'}
      </span>

      {/* Beside the name, or in the free corner below it when the tile is too narrow for both. */}
      {languageName && (
        <span className={`${pill} left-2 bottom-2 max-w-[60%] @[240px]:left-auto @[240px]:bottom-auto @[240px]:right-3 @[240px]:top-3 @[240px]:max-w-[38%] @[400px]:right-5 @[400px]:top-5`} title={`Speaks ${languageName}`}>
          {languageName}
        </span>
      )}

      <div className="absolute z-10 right-2 bottom-2 @[240px]:right-3 @[240px]:bottom-3 @[400px]:right-5 @[400px]:bottom-5 flex items-center gap-2 @[400px]:gap-4 text-white/75">
        {handRaised && (
          <span title="Hand raised"><BiSolidHand className={icon} aria-hidden="true" /></span>
        )}
        {!isMicOn && (
          <span title="Microphone muted"><BiSolidMicrophoneOff className={icon} aria-hidden="true" /></span>
        )}
      </div>
    </section>
  )
}
