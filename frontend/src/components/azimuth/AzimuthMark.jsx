// Azimuth's mark (architecture §1): a circle and one needle. He gives a bearing toward a figure.
// No rose, no letters, no second needle.
//   rest:      the needle holds its bearing
//   searching: it swings while Azimuth looks for the view
//   found:     teal, the color Azimuth takes when he returns a figure; `settle` (a number that
//              changes on each answer) swings it in once, then it holds
//   light:     drawn for a light surface (the header's white pill when his tab is open)
const NEEDLE = 'M12 3.6 13.45 12 12 13.4 10.55 12Z'
const TAIL = 'M10.55 12 12 13.4 13.45 12 12 17.2Z'

export default function AzimuthMark({ size = 24, bearing = 38, searching = false, found = false, settle = 0, dim = false, light = false, alert = false, className = '' }) {
  const motion = searching ? 'azimuth-search' : settle ? 'azimuth-settle' : ''
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden='true'>
      <svg viewBox='0 0 24 24' width={size} height={size}>
        <circle cx='12' cy='12' r='12' className={light ? (found ? 'fill-teal-500/15' : 'fill-black/[0.06]') : found ? 'fill-teal-400/15' : 'fill-white/[0.08]'} />
        <circle cx='12' cy='12' r='8.7' fill='none' strokeWidth='1.1' className={light ? (found ? 'stroke-teal-600/70' : 'stroke-black/35') : found ? 'stroke-teal-300/70' : dim ? 'stroke-white/25' : 'stroke-white/45'} />
        <g
          key={searching ? 'search' : `settle-${settle}`}
          className={motion}
          style={{ transformOrigin: '12px 12px', transformBox: 'view-box', rotate: `${bearing}deg`, '--azimuth-bearing': `${bearing}deg` }}
        >
          <path d={NEEDLE} className={light ? (found ? 'fill-teal-600' : 'fill-black') : found ? 'fill-teal-300' : dim ? 'fill-white/45' : 'fill-white'} />
          <path d={TAIL} className={light ? 'fill-black/25' : found ? 'fill-teal-300/35' : 'fill-white/30'} />
        </g>
        <circle cx='12' cy='12' r='1.15' className={light ? 'fill-white stroke-black' : found ? 'fill-[#0b0b0b] stroke-teal-300' : 'fill-[#0b0b0b] stroke-white'} strokeWidth='0.9' />
      </svg>
      {alert && (
        <span className='absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-teal-300 ring-2 ring-black' />
      )}
    </span>
  )
}
