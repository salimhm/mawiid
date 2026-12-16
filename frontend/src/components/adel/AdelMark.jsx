import { useId } from 'react'

// Adel's mark (architecture §1): a plain shield, empty of any stamp. Adel stands watch and does
// not stamp a verdict, so nothing is ever drawn inside it: no tick, no cross, no letter.
//   calm:    outlined; a slow light sweeps down it while he watches the meeting
//   flagged: amber, the color Adel takes when he raises a flag
//   pulse:   changes each time a new flag arrives, to ring the shield once
const SHIELD = 'M12 3.2 18.6 5.7V11.1C18.6 15.2 15.9 18.8 12 20.3 8.1 18.8 5.4 15.2 5.4 11.1V5.7Z'

export default function AdelMark({ size = 24, flagged = false, high = false, watching = true, pulse = 0, alert = false, className = '' }) {
  const clip = useId()
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden='true'>
      <svg viewBox='0 0 24 24' width={size} height={size}>
        <defs>
          <clipPath id={clip}>
            <path d={SHIELD} />
          </clipPath>
        </defs>
        <circle cx='12' cy='12' r='12' className={flagged ? (high ? 'fill-amber-500/25' : 'fill-amber-400/15') : 'fill-white/[0.08]'} />
        <path
          d={SHIELD}
          strokeWidth='1.6'
          strokeLinejoin='round'
          className={flagged ? (high ? 'fill-amber-500 stroke-amber-500' : 'fill-amber-400/25 stroke-amber-300') : 'fill-transparent stroke-white/80'}
        />
        {watching && !flagged && (
          <g clipPath={`url(#${clip})`}>
            <rect className='adel-sweep' x='4' y='3' width='16' height='3' fill='rgba(255,255,255,0.35)' />
          </g>
        )}
      </svg>
      {pulse > 0 && <span key={pulse} className='adel-ring absolute inset-0 rounded-full border-2 border-amber-400' />}
      {alert && (
        <span className='absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-black' />
      )}
    </span>
  )
}
