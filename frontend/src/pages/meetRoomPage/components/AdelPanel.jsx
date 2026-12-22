import { useEffect, useState } from 'react'
import { BiCreditCard, BiSolidBank, BiKey, BiEnvelope, BiIdCard, BiPlusMedical, BiErrorAlt, BiServer, BiInfoCircle, BiChevronDown, BiRefresh } from 'react-icons/bi'
import AdelMark from '../../../components/adel/AdelMark'
import { SEVERITY, clauseInfo, detectorInfo, packName } from '../../../lib/adel'

const KIND_ICON = {
  card: BiCreditCard,
  bank: BiSolidBank,
  secret: BiKey,
  contact: BiEnvelope,
  id: BiIdCard,
  health: BiPlusMedical,
  incident: BiErrorAlt,
  outage: BiServer,
  other: BiInfoCircle,
}

const SEVERITY_STYLE = {
  high: { pill: 'bg-amber-500 text-black', tick: 'bg-amber-500', border: 'border-amber-500/40', text: 'text-amber-400' },
  watch: { pill: 'bg-amber-300/15 text-amber-300', tick: 'bg-amber-300', border: 'border-amber-300/20', text: 'text-amber-300' },
  info: { pill: 'bg-white/[0.08] text-white/70', tick: 'bg-white/60', border: 'border-white/10', text: 'text-white/60' },
}

const pad = (n) => String(n).padStart(2, '0')
const clock = (seconds) => `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`

// When a flag was raised: on the meeting clock when it runs, otherwise the time of day.
function useFlagTime(getElapsed, visible) {
  const [now, setNow] = useState(() => ({ wall: Date.now(), elapsed: getElapsed() }))
  useEffect(() => {
    if (!visible)
      return
    const tick = () => setNow({ wall: Date.now(), elapsed: getElapsed() })
    tick()
    const interval = setInterval(tick, 5000)
    return () => clearInterval(interval)
  }, [visible, getElapsed])
  const startedAt = now.elapsed == null ? null : now.wall - now.elapsed * 1000
  return {
    startedAt,
    now,
    label: (iso) => {
      const at = Date.parse(iso)
      if (startedAt != null && at >= startedAt - 60000)
        return clock(Math.max(0, (at - startedAt) / 1000))
      return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    },
  }
}

function SeverityPill({ severity }) {
  return (
    <span className={`inline-flex items-center h-5 px-2 rounded-full font-montserrat text-[10px] font-bold uppercase tracking-wider ${SEVERITY_STYLE[severity].pill}`}>
      {SEVERITY[severity].label}
    </span>
  )
}

// The meeting as a line, with a tick where each flag was raised: where the sensitive moments
// were, at a glance. Ticks are buttons that open their clause.
function WatchLine({ flags, time, onPick }) {
  if (!flags.length)
    return null
  const first = Date.parse(flags[0].created_at)
  const start = time.startedAt ?? first - 60000
  const end = Math.max(time.now.wall, Date.parse(flags.at(-1).created_at) + 1000, start + 60000)
  const span = end - start
  return (
    <div className='flex flex-col gap-1.5'>
      <div className='relative h-7'>
        <div className='absolute left-0 right-0 top-1/2 h-px bg-white/15' />
        {flags.map((flag) => {
          const left = Math.min(100, Math.max(0, ((Date.parse(flag.created_at) - start) / span) * 100))
          return (
            <button
              key={flag.flag_id}
              type='button'
              onClick={() => onPick(flag)}
              title={`${SEVERITY[flag.severity].label} · ${clauseInfo(flag.pack_id, flag.clause_id).title} · ${time.label(flag.created_at)}`}
              aria-label={`${SEVERITY[flag.severity].label} flag at ${time.label(flag.created_at)}`}
              className='absolute top-0 bottom-0 w-3 -ml-1.5 grid place-items-center cursor-pointer group'
              style={{ left: `${left}%` }}
            >
              <span className={`block w-[3px] rounded-full transition-transform group-hover:scale-y-125 ${SEVERITY_STYLE[flag.severity].tick} ${flag.severity === 'high' ? 'h-6' : flag.severity === 'watch' ? 'h-4' : 'h-2.5'}`} />
            </button>
          )
        })}
      </div>
      <div className='flex justify-between font-inter text-[10px] tabular-nums text-white/35'>
        <span>{time.startedAt != null ? '00:00' : 'First flag'}</span>
        <span>Now{time.now.elapsed != null ? ` · ${clock(time.now.elapsed)}` : ''}</span>
      </div>
    </div>
  )
}

function Evidence({ flag, span, time }) {
  const spans = flag.evidence.span_ids.map(span).filter(Boolean)
  const who = [...new Set(spans.map((entry) => entry.speaker))]
  const count = flag.evidence.span_ids.length
  return (
    <span className='font-inter text-[11px] text-white/40'>
      {who.length ? `${who.join(', ')} · ` : ''}
      {count} phrase{count === 1 ? '' : 's'} · {time.label(flag.created_at)}
    </span>
  )
}

function ClauseCard({ group, open, onToggle, reviewedAll, onReview, span, time }) {
  const clause = clauseInfo(group.pack_id, group.clause_id)
  const style = SEVERITY_STYLE[group.severity]
  const draft = group.pack_version.includes('draft')
  return (
    <li id={`adel-${group.key.replace(/\W+/g, '-')}`} className={`adel-in rounded-[18px] border bg-white/[0.02] transition-opacity ${style.border} ${reviewedAll ? 'opacity-55' : ''}`}>
      <button type='button' onClick={onToggle} aria-expanded={open} className='w-full text-left p-3.5 flex flex-col gap-2 cursor-pointer'>
        <span className='flex items-center gap-2'>
          <SeverityPill severity={group.severity} />
          <span className='font-montserrat text-[11px] font-semibold text-white/80'>{packName(group.pack_id)}</span>
          {clause.ref && <span className='font-inter text-[11px] text-white/45'>{clause.ref}</span>}
          <span className='ml-auto flex items-center gap-1.5 font-inter text-[11px] text-white/45 tabular-nums'>
            {group.flags.length > 1 && <span className='rounded-full bg-white/[0.08] px-1.5 text-white/70'>×{group.flags.length}</span>}
            {time.label(group.latest.created_at)}
            <BiChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
        </span>
        <span className='font-inter text-[13px] leading-snug text-white'>{clause.title}</span>
        {!open && <span className='font-inter text-[12px] leading-snug text-white/55 line-clamp-2'>{group.latest.note}</span>}
        {reviewedAll && <span className='font-montserrat text-[10px] font-semibold uppercase tracking-wider text-white/45'>Reviewed</span>}
      </button>

      {open && (
        <div className='px-3.5 pb-3.5 flex flex-col gap-3'>
          <ul className='flex flex-col gap-2.5 border-t border-white/[0.06] pt-3'>
            {[...group.flags].reverse().map((flag) => {
              const detector = detectorInfo(flag.detector_id)
              const Icon = KIND_ICON[detector.kind]
              return (
                <li key={flag.flag_id} className='flex gap-2.5'>
                  <span className={`mt-0.5 w-7 h-7 shrink-0 grid place-items-center rounded-full bg-white/[0.06] ${SEVERITY_STYLE[flag.severity].text}`}>
                    <Icon className='w-3.5 h-3.5' />
                  </span>
                  <span className='flex-1 min-w-0 flex flex-col gap-0.5'>
                    <span className='flex items-center gap-1.5 font-inter text-[12px] font-medium text-white/85'>
                      {detector.label}
                      {detector.language && <span className='rounded bg-white/[0.08] px-1 text-[9px] font-semibold text-white/55'>{detector.language}</span>}
                    </span>
                    <span className='font-inter text-[12px] leading-snug text-white/65 select-text'>{flag.note}</span>
                    <Evidence flag={flag} span={span} time={time} />
                  </span>
                </li>
              )
            })}
          </ul>
          <div className='flex items-center gap-2'>
            <button
              type='button'
              onClick={onReview}
              className={`h-8 px-3.5 rounded-full font-montserrat text-[11px] font-semibold transition-colors cursor-pointer ${reviewedAll ? 'border border-white/15 text-white/70 hover:bg-white/[0.08]' : 'bg-white text-black hover:bg-white/90'}`}
            >
              {reviewedAll ? 'Mark as not reviewed' : 'Mark as reviewed'}
            </button>
            <span className='ml-auto font-inter text-[10px] text-white/30 truncate' title={`${group.pack_id} ${group.pack_version} · ${group.clause_id}`}>
              {group.clause_id}{draft ? ' · draft pack' : ''}
            </span>
          </div>
        </div>
      )}
    </li>
  )
}

const FILTERS = ['all', 'high', 'watch', 'info']

export default function AdelPanel({ adel, visible })
{
  const [filter, setFilter] = useState('all')
  const [openKey, setOpenKey] = useState(null)
  const time = useFlagTime(adel.getElapsed, visible)
  const { setPanelVisible } = adel

  useEffect(() => {
    setPanelVisible(visible)
    return () => setPanelVisible(false)
  }, [visible, setPanelVisible])

  // A high flag's card or a click on the timeline opens the newest clause.
  useEffect(() => {
    if (visible && !openKey && adel.groups[0] && adel.groups[0].severity === 'high')
      setOpenKey(adel.groups[0].key)
    // Only when the tab is shown, not on every new flag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const groups = adel.groups.filter((group) => filter === 'all' || group.severity === filter)
  const isReviewed = (group) => group.flags.every((flag) => adel.reviewed.has(flag.flag_id))
  const total = adel.flags.length
  const packs = [...new Map(adel.flags.map((flag) => [flag.pack_id, flag.pack_version])).entries()]
  const top = total ? (adel.counts.high ? 'high' : adel.counts.watch ? 'watch' : 'info') : null

  const pick = (flag) => {
    const group = adel.groups.find((entry) => entry.flags.some((item) => item.flag_id === flag.flag_id))
    if (!group)
      return
    setFilter('all')
    setOpenKey(group.key)
    requestAnimationFrame(() => document.getElementById(`adel-${group.key.replace(/\W+/g, '-')}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  const status = adel.status === 'loading'
    ? 'Loading flags…'
    : adel.status === 'error'
      ? 'Could not load the flags'
      : total
        ? `${adel.open} to review · ${total} flag${total > 1 ? 's' : ''} in this meeting`
        : 'Watching · nothing flagged'

  return (
    <div className='h-full flex flex-col'>
      <div className='shrink-0 flex items-center gap-3 px-4 pb-3'>
        <AdelMark size={36} flagged={total > 0} high={top === 'high'} pulse={adel.pulse} />
        <div className='flex-1 min-w-0'>
          <p className='font-montserrat text-[14px] font-semibold text-white'>
            Adel <span className='font-inter text-[11px] font-normal text-white/40'>· Compliance watch</span>
          </p>
          <p className='font-inter text-[11px] text-white/45 truncate' aria-live='polite'>{status}</p>
        </div>
        {adel.open > 0 && (
          <button
            type='button'
            onClick={() => adel.toggleReviewed(adel.flags.map((flag) => flag.flag_id), true)}
            className='shrink-0 h-8 px-3 rounded-full border border-white/15 font-montserrat text-[11px] font-semibold text-white/75 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer'
          >
            Review all
          </button>
        )}
      </div>

      <div className='meet-scrollbar flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-4'>
        {adel.status === 'error' && (
          <div className='mx-1 rounded-[16px] bg-white/[0.05] p-3.5 flex items-center gap-3'>
            <p className='flex-1 font-inter text-[12px] text-white/70'>Adel&apos;s flags could not be loaded. New ones still arrive live.</p>
            <button type='button' onClick={adel.retry} className='shrink-0 h-8 px-3 flex items-center gap-1.5 rounded-full bg-white text-black font-montserrat text-[11px] font-semibold cursor-pointer'>
              <BiRefresh className='w-4 h-4' /> Retry
            </button>
          </div>
        )}

        {total > 0 ? (
          <>
            <div className='px-1'>
              <WatchLine flags={adel.flags} time={time} onPick={pick} />
            </div>

            <div role='radiogroup' aria-label='Show flags' className='grid grid-cols-4 gap-1 p-1 rounded-full bg-white/[0.06]'>
              {FILTERS.map((value) => {
                const count = value === 'all' ? total : adel.counts[value]
                return (
                  <button
                    key={value}
                    type='button'
                    role='radio'
                    aria-checked={filter === value}
                    disabled={!count}
                    onClick={() => setFilter(value)}
                    className={`h-8 rounded-full font-montserrat text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-default ${filter === value ? 'bg-white text-black' : 'text-white/60 hover:text-white'}`}
                  >
                    {value === 'all' ? 'All' : SEVERITY[value].label} <span className='tabular-nums opacity-60'>{count}</span>
                  </button>
                )
              })}
            </div>

            <ul className='flex flex-col gap-2'>
              {groups.map((group) => (
                <ClauseCard
                  key={group.key}
                  group={group}
                  open={openKey === group.key}
                  onToggle={() => setOpenKey(openKey === group.key ? null : group.key)}
                  reviewedAll={isReviewed(group)}
                  onReview={() => adel.toggleReviewed(group.flags.map((flag) => flag.flag_id), !isReviewed(group))}
                  span={adel.span}
                  time={time}
                />
              ))}
            </ul>
          </>
        ) : adel.status !== 'error' && (
          <div className='flex-1 flex flex-col items-center justify-center text-center gap-3 px-6 py-10'>
            <AdelMark size={56} watching={adel.status !== 'loading'} />
            <p className='font-montserrat text-[14px] font-semibold text-white'>Nothing flagged</p>
            <p className='font-inter text-[12px] leading-relaxed text-white/45 max-w-[260px]'>
              Adel checks what is said against your company&apos;s compliance packs: card numbers, health details, credentials, incidents. If a pack names it, you will see it here.
            </p>
          </div>
        )}
      </div>

      <div className='shrink-0 border-t border-white/[0.08] px-4 py-3 flex flex-col gap-1'>
        <p className='font-inter text-[11px] leading-relaxed text-white/45'>
          Adel flags what a pack names. He does not certify: your legal owner decides. Only the host and moderators see this.
        </p>
        {packs.length > 0 && (
          <p className='font-inter text-[10px] text-white/30 truncate'>
            {packs.map(([id, version]) => `${packName(id)} ${version}`).join(' · ')}
          </p>
        )}
      </div>
    </div>
  )
}
