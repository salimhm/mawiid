// Atlas's face: the five bars of the Mawiid wave in a circle. They move while Atlas hears
// the meeting, rest when it is quiet, and fade when it cannot listen.
const BARS = [
  { h: 8.9, lift: 0 },
  { h: 4, lift: 1.2 },
  { h: 4, lift: 3.1 },
  { h: 4, lift: 1.2 },
  { h: 8.9, lift: 0 },
]
const BOTTOM = 16.45

export default function AtlasMark({ size = 24, live = false, muted = false, alert = false, className = '' }) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden='true'>
      <svg viewBox='0 0 24 24' width={size} height={size} className={live ? 'atlas-live' : ''}>
        <circle cx='12' cy='12' r='12' className={muted ? 'fill-secondary-light_gray' : 'fill-primary-blue_accent'} />
        {BARS.map((bar, index) => (
          <rect
            key={index}
            className='atlas-bar'
            style={{ animationDelay: `${index * 0.12}s` }}
            x={12 - 2 * 3.2 + index * 3.2 - 0.9}
            y={BOTTOM - bar.lift - bar.h}
            width='1.8'
            height={bar.h}
            rx='0.9'
            fill={muted ? 'rgba(255,255,255,0.8)' : '#fff'}
          />
        ))}
      </svg>
      {alert && (
        <span className='absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-primary-red_accent ring-2 ring-black' />
      )}
    </span>
  )
}
