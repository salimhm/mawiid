import { useLayoutEffect, useRef, useState } from 'react'
import { participantColor } from '../../../lib/participantColor'
import { textDirection } from '../../../lib/textDirection'

// How close to the bottom (px) still counts as "reading the latest".
const STICK_THRESHOLD = 24

// A speaker's line reads right to left when most of its letters are Arabic (or Hebrew).
// Set on the whole line, not per piece: pieces each with their own direction are laid out
// left to right by the line around them, so new Arabic text would land on the wrong side.
function turnDirection(turn) {
    return textDirection(turn.segments.map((segment) => segment.text).join(' ')) || 'ltr'
}

// Subtitles from the AI translation worker: one line per turn of speech, the latest last
// (see mergeCaption in useRoom). A speaker's text keeps joining their line until someone
// else talks, or until it switches between left to right and right to left. Only finished
// text is shown, in full.
// Text still in another language (no translation came back) is dimmed.
// The box scrolls, following the newest text unless the reader has scrolled up.
// It spans the width of the video area (same side margins as the tiles) and floats over the
// bottom of it, small or bigger, in full screen or not: the people behind it keep their size
// and place when captions open, close or grow.
// Shown while the AI worker reduces captions to keep up with the load (level from useRoom).
const REDUCED_TEXT = {
    1: 'Captions reduced: the server is busy',
    2: 'Captions reduced: the server is busy',
    3: 'Translations paused: the server is busy',
}

export default function MeetCaptions({ captions = [], open = false, fullScreen = false, colorOf = participantColor, onClear, level = 0 })
{
    const listRef = useRef(null)
    const [following, setFollowing] = useState(true)
    const [expanded, setExpanded] = useState(false)

    // Runs on every caption change, including a partial caption growing in place.
    useLayoutEffect(() => {
        const list = listRef.current
        if (list && following)
            list.scrollTop = list.scrollHeight
    }, [captions, following, expanded])

    if (fullScreen && (!open || !captions.length))
        return null

    const handleScroll = () => {
        const list = listRef.current
        if (!list)
            return
        const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= STICK_THRESHOLD
        if (atBottom !== following)
            setFollowing(atBottom)
    }

    const jumpToLatest = () => {
        const list = listRef.current
        if (list)
            list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
        setFollowing(true)
    }

    // A fixed height (not one that grows per line), so the box does not jump with every caption.
    const height = fullScreen
        ? (expanded ? 'max-h-[50vh]' : 'max-h-28 sm:max-h-36')
        : (expanded ? 'h-[36vh]' : 'h-24 sm:h-32')

    const box = (
            <div className='relative rounded-2xl bg-black/55 text-white backdrop-blur-md [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]'>
                {REDUCED_TEXT[level] && (
                    <div className='absolute left-2 top-1.5 z-10 rounded-full bg-amber-500/80 px-2 py-0.5 text-xs text-black [text-shadow:none]' role='status'>
                        {REDUCED_TEXT[level]}
                    </div>
                )}
                <div className='absolute right-2 top-1.5 z-10 flex gap-1'>
                    {onClear && (
                        <button
                            type='button'
                            className='rounded-full px-2 py-0.5 text-xs text-white/70 hover:bg-white/10 hover:text-white cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent'
                            disabled={!captions.length}
                            onClick={onClear}
                        >
                            Clear
                        </button>
                    )}
                    <button
                        type='button'
                        className='rounded-full px-2 py-0.5 text-xs text-white/70 hover:bg-white/10 hover:text-white cursor-pointer'
                        aria-expanded={expanded}
                        onClick={() => setExpanded((prev) => !prev)}
                    >
                        {expanded ? 'Smaller' : 'Bigger'}
                    </button>
                </div>
                <div
                    ref={listRef}
                    onScroll={handleScroll}
                    className={`${height} transition-[height,max-height] duration-300 ease-out overflow-y-auto overscroll-contain px-3 py-2 pr-32 flex flex-col gap-1`}
                    role='log'
                    aria-live='polite'
                    aria-label='Live captions'
                >
                    {!captions.length && (
                        <p className='text-sm sm:text-base text-white/50 italic'>Captions appear here when someone speaks.</p>
                    )}
                    {captions.map((turn) => {
                        return (
                            <p key={turn.id} dir={turnDirection(turn)} className='text-sm sm:text-lg leading-snug'>
                                {/* bdi: a Latin name keeps its own order inside an Arabic line */}
                                <span className='font-semibold' style={{ color: colorOf(turn.speakerId).text }}><bdi>{turn.speaker}</bdi>: </span>
                                {turn.segments.map((caption, index) => (
                                    <span key={caption.id}>
                                        {index > 0 && ' '}
                                        <span className={!caption.foreign ? '' : 'text-white/70 italic'}>{caption.text}</span>
                                    </span>
                                ))}
                            </p>
                        )
                    })}
                </div>
                {!following && (
                    <button
                        type='button'
                        className='absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[#2346FA] px-3 py-1 text-xs sm:text-sm shadow-lg hover:bg-blue-500 cursor-pointer'
                        onClick={jumpToLatest}
                    >
                        Latest ↓
                    </button>
                )}
            </div>
    )

    if (fullScreen)
        return (
            <div className='fixed bottom-36 inset-x-2 sm:inset-x-6 lg:inset-x-8 z-[55]'>
                {box}
            </div>
        )

    // No height of its own, so it takes no room from the tiles: the box hangs from this line,
    // just above the controls.
    return (
        <div className='relative z-40 h-0 shrink-0' inert={!open}>
            <div className={`absolute inset-x-0 bottom-0 px-[clamp(8px,2vw,16px)] md:px-[clamp(12px,2.5vw,40px)] transition duration-300 ease-out motion-reduce:transition-none ${open ? 'opacity-100' : 'opacity-0 translate-y-3 pointer-events-none'}`}>
                {box}
            </div>
        </div>
    )
}
