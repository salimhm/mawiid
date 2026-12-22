import MeetHeader from './components/MeetHeader'
import MeetMain from './components/MeetMain'
import MeetControls from './components/MeetControls'
import MeetCaptions from './components/MeetCaptions'
import MeetTimer from './components/MeetTimer'
import { AnisNudge, AnisLeaveCheck } from './components/AnisNudge'
import AdelAlert from './components/AdelAlert'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useRoom } from '../../hooks/useRoom'
import { useAnis } from '../../hooks/useAnis'
import { useAdel } from '../../hooks/useAdel'
import { useAzimuth } from '../../hooks/useAzimuth'
import { ADEL_ROLES } from '../../lib/adel'
import { createColorAllocator } from '../../lib/participantColor'

// The layout someone picked (grid or speaker), kept for their next meetings.
const LAYOUT_KEY = 'mawiid.layout'

function savedLayout() {
    try {
        return localStorage.getItem(LAYOUT_KEY) === 'speaker' ? 'speaker' : 'grid'
    } catch {
        return 'grid'
    }
}

const STATUS_MESSAGES = {
    connecting: 'Joining the mawiid…',
    reconnecting: 'Connection lost, reconnecting…',
    waiting: 'Waiting for the host to let you in…',
    disconnected: 'You left the mawiid.',
    removed: 'You were removed from the mawiid.',
    replaced: 'You were disconnected because your account joined this mawiid from another device or tab.',
    ended: 'The mawiid has ended.',
    lost: 'You lost the connection to the mawiid.',
}

export default function MeetRoomPage() {
    const location = useLocation()
    const navigate = useNavigate()
    const { roomCode: urlRoomCode } = useParams()
    const initialMediaState = location.state?.mediaState || null

    const room = useRoom(urlRoomCode, {
        initialCamOn: initialMediaState?.isCamActive ?? false,
        initialMicOn: initialMediaState?.isMicActive ?? false,
        initialDeafened: initialMediaState?.isDeafened ?? false,
        videoDeviceId: initialMediaState?.selectedDevices?.video || '',
        audioDeviceId: initialMediaState?.selectedDevices?.audio || '',
        speakerDeviceId: initialMediaState?.selectedDevices?.speaker || '',
    })

    const azimuthRef = useRef(null)
    const anis = useAnis({
        roomCode: urlRoomCode,
        captions: room.captions,
        timer: room.timer,
        listening: Boolean(room.localUser.translationEnabled),
        initialBrief: location.state?.anisBrief,
        isHost: room.localUser.role === 'host',
        subscribeAnis: room.subscribeAnis,
        subscribeAdel: room.subscribeAdel,
        voice: room.voiceQuestion,
        onAzimuthQuestion: useCallback((text) => {
            azimuthRef.current?.ask(text, { source: 'voice' })
            azimuthRef.current?.requestOpen()
        }, []),
        captureUp: room.status === 'connected' ? room.captionWorker : null,
    })
    // Adel's flags: host and moderators only (architecture §8.5).
    const adel = useAdel({
        roomCode: urlRoomCode,
        enabled: room.status === 'connected' && ADEL_ROLES.includes(room.localUser.role),
        subscribeAdel: room.subscribeAdel,
        captions: room.captions,
        timer: room.timer,
    })
    // Azimuth: anyone in the meeting can ask; each person's answers are theirs only.
    const azimuth = useAzimuth({
        roomCode: urlRoomCode,
        enabled: room.status === 'connected',
        subscribeAzimuth: room.subscribeAzimuth,
        captions: room.captions,
        timer: room.timer,
    })
    azimuthRef.current = azimuth.enabled ? azimuth : null
    const [leaveCheck, setLeaveCheck] = useState(false)

    const [fullScreen, setFullScreen] = useState(false)
    const [layout, setLayout] = useState(savedLayout)
    const changeLayout = (next) => {
        setLayout(next)
        try {
            localStorage.setItem(LAYOUT_KEY, next)
        } catch {
            // Storage blocked: the choice holds for this meeting only.
        }
    }
    const { notice, clearNotice } = room
    // Lives as long as the page, so people keep their color while they stay.
    const [colorAllocator] = useState(createColorAllocator)
    const colorOf = useMemo(
        () => colorAllocator.assign([room.localUser, ...room.participants]),
        [colorAllocator, room.localUser, room.participants],
    )

    useEffect(() => {
        if (!notice)
            return
        const timer = setTimeout(clearNotice, 4000)
        return () => clearTimeout(timer)
    }, [notice, clearNotice])

    useEffect(() => {
        if (room.status !== 'ended')
            return
        navigate('/meet-ended', {
            replace: true,
            state: {
                roomCode: room.roomCode || urlRoomCode,
                mediaState: initialMediaState,
                reason: 'ended',
            },
        })
    }, [room.status, room.roomCode, urlRoomCode, initialMediaState, navigate])

    const handleLeave = () => {
        setLeaveCheck(false)
        anis.flush()
        room.leave()
        navigate('/meet-ended', {
            state: {
                roomCode: room.roomCode || urlRoomCode,
                mediaState: initialMediaState,
                reason: 'left',
            },
        })
    }

    const overlayMessage = room.status === 'error' ? room.error : STATUS_MESSAGES[room.status]

    // Anis asks before you leave with a critical point still open.
    const requestLeave = () => {
        if (room.status === 'connected' && anis.analysis.criticalOpen.length)
            setLeaveCheck(true)
        else
            handleLeave()
    }

    return (
        <div className='meet-room flex flex-col h-screen h-[100dvh] bg-black overflow-hidden select-none'>
            <MeetHeader
                fullScreen={fullScreen}
                participants={[room.localUser, ...room.participants]}
                localRole={room.localUser.role}
                isStaff={room.isStaff}
                moderation={room.moderation}
                settings={room.settings}
                onUpdateSettings={room.updateSettings}
                typing={room.typing}
                onTyping={room.sendTyping}
                messages={room.messages}
                roomEvents={room.roomEvents}
                hasOlderMessages={room.hasOlderMessages}
                joinedAtMessageId={room.joinedAtMessageId}
                loadingOlderMessages={room.loadingOlderMessages}
                onSendMessage={room.sendMessage}
                onRetryMessage={room.retryMessage}
                onLoadOlderMessages={room.loadOlderMessages}
                colorOf={colorOf}
                roomCode={room.roomCode}
                anis={anis}
                adel={adel}
                azimuth={azimuth}
                listening={Boolean(room.localUser.translationEnabled)}
                onEnableListening={room.localUser.translationEnabled ? undefined : room.toggleTranslation}
            />
            <MeetTimer timer={room.timer} />
            <MeetMain
                localUser={room.localUser}
                participants={room.participants}
                fullScreen={fullScreen}
                colorOf={colorOf}
                layout={layout}
                spotlightId={room.spotlightId}
                onStopScreenShare={room.toggleScreenShare}
            />
            <MeetCaptions open={room.localUser.translationEnabled} captions={room.captions} level={room.captionLevel} onClear={room.clearCaptions} fullScreen={fullScreen} colorOf={colorOf} />
            <MeetControls
                fullScreen={fullScreen}
                setFullScreen={setFullScreen}
                layout={layout}
                onLayoutChange={changeLayout}
                micOn={room.localUser.isMicOn}
                camOn={room.localUser.isCamOn}
                handRaised={room.localUser.handRaised}
                language={room.localUser.language}
                onMicToggle={room.toggleMic}
                onCamToggle={room.toggleCam}
                deafened={room.deafened}
                onDeafenToggle={room.toggleDeafen}
                activeDevices={room.activeDevices}
                onDeviceSelect={room.selectDevice}
                onScreenShareToggle={room.toggleScreenShare}
                onHandToggle={room.toggleHand}
                translationEnabled={room.localUser.translationEnabled}
                onTranslationToggle={room.toggleTranslation}
                onLanguageChange={room.setLanguage}
                onReaction={room.sendReaction}
                onLeave={requestLeave}
                roomCode={room.roomCode}
                onAzimuth={azimuth.enabled && adel.enabled ? azimuth.requestOpen : undefined}
            />

            {overlayMessage && (
                <div className='fixed inset-0 z-[70] flex flex-col items-center justify-center gap-6 bg-black/85 backdrop-blur-sm px-6 text-center'>
                    <p className='text-primary-white font-montserrat text-lg sm:text-2xl'>{overlayMessage}</p>
                    {room.status === 'lost' && (
                        <button className='rounded-full bg-[#2346FA] px-6 py-2 text-white hover:bg-blue-500 transition cursor-pointer' onClick={room.rejoin}>
                            Rejoin
                        </button>
                    )}
                    {['error', 'disconnected', 'removed', 'replaced', 'ended', 'lost', 'waiting'].includes(room.status) && (
                        <button className='rounded-full border border-white/30 px-6 py-2 text-white hover:bg-white/10 transition cursor-pointer' onClick={() => navigate('/')}>
                            Back to home
                        </button>
                    )}
                </div>
            )}

            {(room.knocks.length > 0 || anis.nudge || (adel.enabled && adel.alert)) && (
                <div className='fixed top-16 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 w-[calc(100vw-32px)] max-w-sm pointer-events-none [&>*]:pointer-events-auto'>
                    {adel.enabled && (
                        <AdelAlert
                            flag={adel.alert}
                            onOpen={() => {
                                adel.dismissAlert()
                                adel.requestOpen()
                            }}
                            onDismiss={adel.dismissAlert}
                        />
                    )}
                    <AnisNudge
                        nudge={anis.nudge}
                        onOpen={() => {
                            anis.dismissNudge()
                            anis.requestOpen()
                        }}
                        onDismiss={anis.dismissNudge}
                    />
                    {room.knocks.map(({ userId, userName }) => (
                        <div key={userId} className='flex items-center justify-between gap-3 rounded-2xl border border-white/20 bg-black/80 backdrop-blur-xl px-4 py-3 text-white'>
                            <span className='text-sm'>{userName} wants to join</span>
                            <div className='flex gap-2'>
                                <button className='rounded-full bg-[#2346FA] px-3 py-1 text-sm hover:bg-blue-500 cursor-pointer' onClick={() => room.admit(userId)}>Admit</button>
                                <button className='rounded-full border border-white/30 px-3 py-1 text-sm hover:bg-white/10 cursor-pointer' onClick={() => room.deny(userId)}>Deny</button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {leaveCheck && (
                <AnisLeaveCheck items={anis.analysis.criticalOpen} onStay={() => setLeaveCheck(false)} onLeave={handleLeave} />
            )}

            {room.reactions.length > 0 && (
                <div className='pointer-events-none fixed bottom-28 left-4 sm:left-8 z-[55] flex flex-col-reverse gap-2' aria-live='polite'>
                    {room.reactions.map((entry) => (
                        <div key={entry.id} className='reaction-float flex items-center gap-2 rounded-full bg-black/60 backdrop-blur-md px-3 py-1.5 text-white'>
                            <span className='text-3xl leading-none'>{entry.reaction}</span>
                            <span className='text-sm'>{entry.name}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
