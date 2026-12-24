import { useLayoutEffect, useState } from 'react'
import ParticipantTile from './ParticipantTile'
import ScreenShareStage from './ScreenShareStage'
import { participantColor } from '../../../lib/participantColor'
import { tileLayout } from '../../../lib/tileLayout'

// The size of an element that comes and goes: the grid is not there in speaker view or while
// someone presents, and each time it comes back it is a new element. A callback ref follows
// each one. A plain ref, read once on mount, never measured the grid for someone who joined
// in speaker view: its size stayed 0 and everyone was stacked in a single column.
function useElementSize() {
  const [element, setElement] = useState(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useLayoutEffect(() => {
    if (!element) return

    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }

    // Once now, so the first paint already has the right tiles.
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  return [setElement, size]
}

export default function MeetMain({
  localUser = {},
  participants = [],
  fullScreen = false,
  colorOf = participantColor,
  layout = 'grid',
  spotlightId = null,
  onStopScreenShare,
}) {
  const [pinnedScreenId, setPinnedScreenId] = useState(null)
  const [gridRef, stageSize] = useElementSize()

  const users = [
    { ...localUser, isLocal: true },
    ...participants.map((participant) => ({
      ...participant,
      isLocal: false,
    })),
  ].filter((person) => person.id || person.userId || person.name)

  const displayName = (user) => user.name?.replace(/\s*\(You\)\s*/gi, '').trim() || (user.isLocal ? 'You' : 'Guest')

  const screens = users
    .filter((user) => user.isScreenSharing && (user.screenStream || user.isLocal))
    .map((user) => ({ id: user.id, name: displayName(user), stream: user.screenStream, isLocal: user.isLocal }))
  const featuredScreen =
    screens.find((screen) => screen.id === pinnedScreenId) ||
    screens.find((screen) => !screen.isLocal) ||
    screens[0] ||
    null

  const others = users.filter((user) => !user.isLocal)
  const featuredSpeaker = layout === 'speaker' && !featuredScreen
    ? others.find((user) => user.id === spotlightId) || others[0] || users[0] || null
    : null

  const stage_class = [
    'flex-1 min-h-0 w-full flex',
    'px-[clamp(8px,2vw,16px)] md:px-[clamp(12px,2.5vw,40px)]',
    fullScreen
      ? 'pt-[66px] pb-[82px] md:pt-[76px] md:pb-[92px]'
      : 'pt-[6px] pb-[12px] md:pt-[10px] md:pb-[18px]',
  ].join(' ')

  const tile = (user, index, compact = false) => (
    <ParticipantTile
      key={user.id || user.userId || index}
      color={colorOf(user.id)}
      name={user.name || (user.isLocal ? 'You' : 'Guest')}
      stream={user.stream || null}
      isCamOn={Boolean(user.isCamOn)}
      isMicOn={Boolean(user.isMicOn)}
      handRaised={Boolean(user.handRaised)}
      isSpeaking={Boolean(user.isSpeaking)}
      isLocal={Boolean(user.isLocal)}
      compact={compact}
      language={user.language}
    />
  )

  const item_class = 'shrink-0 h-full aspect-video lg:h-auto lg:w-full'

  const spotlight = (stage, strip) => (
    <main className={stage_class}>
      <div className='w-full min-h-0 flex flex-col lg:flex-row gap-2.5 md:gap-4'>
        <div className='flex-1 min-h-0 min-w-0 flex'>{stage}</div>
        {strip.length > 0 && (
          <aside
            className='shrink-0 flex flex-row lg:flex-col gap-2 md:gap-3 h-24 sm:h-28 md:h-32 lg:h-auto lg:w-[clamp(180px,18vw,260px)] overflow-x-auto overflow-y-hidden lg:overflow-x-hidden lg:overflow-y-auto overscroll-contain'
            aria-label='Participants'
          >
            {strip}
          </aside>
        )}
      </div>
    </main>
  )

  const stripTiles = (list) => list.map((user, index) => (
    <div key={user.id || user.userId || index} className={item_class}>
      {tile(user, index, true)}
    </div>
  ))

  if (featuredScreen) {
    const waiting = screens
      .filter((screen) => screen !== featuredScreen)
      .map((screen) => (
        <div key={`screen:${screen.id}`} className={item_class}>
          <ScreenShareStage
            thumbnail
            name={screen.name}
            stream={screen.stream}
            isLocal={screen.isLocal}
            onSelect={() => setPinnedScreenId(screen.id)}
          />
        </div>
      ))
    return spotlight(
      <ScreenShareStage
        key={featuredScreen.id}
        name={featuredScreen.name}
        stream={featuredScreen.stream}
        isLocal={featuredScreen.isLocal}
        onStopSharing={featuredScreen.isLocal ? onStopScreenShare : undefined}
      />,
      [...waiting, ...stripTiles(users)],
    )
  }

  if (featuredSpeaker) {
    return spotlight(
      <div className='flex-1 min-h-0 min-w-0 grid [&>section]:min-h-0'>
        {tile(featuredSpeaker, featuredSpeaker.id)}
      </div>,
      stripTiles(users.filter((user) => user !== featuredSpeaker)),
    )
  }

  const gap = stageSize.width >= 768 ? 12 : 8
  const grid = tileLayout(users.length, stageSize.width, stageSize.height, gap)

  // Rows wrap inside a box exactly as wide as the columns, so a last row that is not full is
  // centered. my-auto (not align-center) keeps the first row reachable when the grid scrolls.
  return (
    <main className={stage_class}>
      <div
        ref={gridRef}
        className={`meet-scrollbar flex-1 min-w-0 min-h-0 flex ${grid?.scroll ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'}`}
      >
        {grid && (
          <div
            className='m-auto flex flex-wrap justify-center'
            style={{ gap, width: grid.cols * grid.tileWidth + (grid.cols - 1) * gap }}
          >
            {users.map((user, index) => (
              <div key={user.id || user.userId || index} style={{ width: grid.tileWidth, height: grid.tileHeight }}>
                {tile(user, index)}
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
