import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../../services/api'
import { useAuth } from '../../hooks/useAuth'
import * as icons from '../../assets/icons'
import dark_logo from '../../assets/logo/mawiid_logo_dark_header.png'
import { ControlButton, DeviceArrow, GROUP } from '../meetRoomPage/components/MeetControls'
import DeviceMenu from '../meetRoomPage/components/DeviceMenu'
import VoiceWave from './components/VoiceWave'
import { useMediaDevices } from './hooks/useMediaDevices'
import AnisMark from '../../components/anis/AnisMark'
import AnisBriefDialog from '../../components/anis/AnisBriefDialog'
import { EMPTY_BRIEF, cleanBrief, loadBrief, saveBrief } from '../../lib/anis'

const TITLE_MAX = 80

const VOICE_HINT = {
    waiting: 'Say hello. The wave moves with your voice.',
    heard: 'We hear you. You’re ready.',
    silent: 'We can’t hear you yet. Try another microphone.',
}

const createError = (err) => err instanceof ApiError && err.code === 'forbidden'
    ? 'Your account is not allowed to create a mawiid. Join an existing one with its code.'
    : errorMessage(err)

function briefSummary({ items, minutes }) {
    if (!items.length)
        return 'Your private meeting copilot'
    const critical = items.filter((item) => item.critical).length
    return `${items.length} point${items.length > 1 ? 's' : ''}, ${minutes} min${critical ? `, ${critical} critical` : ''}`
}

export default function WelcomingPage() {
    const location = useLocation()
    const navigate = useNavigate()
    const [params] = useSearchParams()
    const { user } = useAuth()
    const roomCode = location.state?.roomCode || ''
    // Without a code there is nothing to join, so the page offers to create.
    const isCreator = location.state?.isCreator === true || params.get('creator') === '1' || !roomCode

    const [title, setTitle] = useState('')
    const [creating, setCreating] = useState(false)
    const [actionError, setActionError] = useState('')
    // The brief for Anis, the meeting copilot. A known meeting may already have one.
    const [anisBrief, setAnisBrief] = useState(() => (!isCreator && loadBrief(roomCode)) || EMPTY_BRIEF)
    const [briefOpen, setBriefOpen] = useState(false)
    const [voice, setVoice] = useState('waiting')
    // { kind, x, y } of the open device list.
    const [deviceMenu, setDeviceMenu] = useState(null)
    const closeDeviceMenu = useCallback(() => setDeviceMenu(null), [])
    const closeBrief = useCallback(() => setBriefOpen(false), [])
    const videoRef = useRef(null)

    const {
        micTrack, camTrack, isDeafened,
        devices, selectedDevices, activeDevices,
        toggleMic, toggleCam, toggleDeafen, selectDevice, refreshDevices,
        mediaError,
    } = useMediaDevices()
    const micOn = Boolean(micTrack)
    const camOn = Boolean(camTrack)
    // The microphone is on: the page fills with blue, unless your camera fills it.
    const flooded = micOn && !camOn

    const defaultTitle = user?.user_first_name ? `${user.user_first_name}'s mawiid` : 'New mawiid'
    const error = actionError || mediaError
    const hint = micOn ? VOICE_HINT[voice] : 'Turn on your mic to test it, or join as you are.'

    useEffect(() => {
        if (videoRef.current)
            videoRef.current.srcObject = camTrack ? new MediaStream([camTrack]) : null
    }, [camTrack])

    const handleDeviceClick = (kind, event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        refreshDevices()
        setDeviceMenu(deviceMenu?.kind === kind ? null : { kind, x: rect.left + rect.width / 2, y: rect.top })
    }

    const handleSubmit = async (event) => {
        event.preventDefault()
        if (creating)
            return
        setActionError('')

        const state = {
            mediaState: { isMicActive: micOn, isCamActive: camOn, isDeafened, selectedDevices },
            anisBrief,
        }
        if (!isCreator) {
            if (anisBrief.items.length)
                saveBrief(roomCode, anisBrief)
            navigate(`/meet/${roomCode}`, { state })
            return
        }

        setCreating(true)
        try {
            const room = await api.createRoom(title.trim() || defaultTitle)
            navigate(`/meet/${room.room_uid}`, { state })
        } catch (err) {
            setActionError(createError(err))
            setCreating(false)
        }
    }

    return (
        <div className='meet-room min-h-screen min-h-[100dvh] w-full flex bg-primary-black p-2 sm:p-3 text-white'>
            <form
                onSubmit={handleSubmit}
                className='relative isolate flex-1 min-w-0 flex flex-col overflow-hidden rounded-[24px] sm:rounded-[32px] border border-white/10 bg-[#0b0b0b]'
            >
                <div aria-hidden='true' className={`lobby-flood absolute inset-0 -z-10 bg-primary-blue_accent ${flooded ? 'is-on' : ''}`} />
                {/* Mirrored, as people know their own face. */}
                <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    aria-label='Your camera'
                    aria-hidden={!camOn}
                    className={`absolute inset-0 -z-10 w-full h-full object-cover -scale-x-100 transition-opacity duration-500 ${camOn ? 'opacity-100' : 'opacity-0'}`}
                />
                <div aria-hidden='true' className={`absolute inset-0 -z-10 lobby-shade transition-opacity duration-500 ${camOn ? 'opacity-100' : 'opacity-0'}`} />

                <header className='shrink-0 px-4 sm:px-6 pt-4 sm:pt-5 short:pt-3'>
                    <button type='button' onClick={() => navigate('/')} aria-label='Go to Mawiid home'>
                        <img src={dark_logo} alt='' className='h-7 sm:h-9 w-auto' />
                    </button>
                </header>

                <div className='shrink-0 px-4 pt-6 sm:pt-2 short:-mt-8 short:pt-0 text-center'>
                    {isCreator ? (
                        <>
                            <label htmlFor='mawiid-title' className='block font-inter text-sm sm:text-base text-white/80'>Name your mawiid</label>
                            <input
                                id='mawiid-title'
                                value={title}
                                onChange={(event) => setTitle(event.target.value)}
                                placeholder={defaultTitle}
                                maxLength={TITLE_MAX}
                                disabled={creating}
                                autoComplete='off'
                                enterKeyHint='go'
                                className={`mt-1 w-full max-w-[900px] bg-transparent border-b-2 border-white/20 hover:border-white/50 focus:border-white outline-none pb-1.5 text-center font-montserrat font-bold leading-tight text-white placeholder:text-white/60 text-ellipsis transition-colors ${title.length > 26 ? 'text-xl sm:text-3xl short:text-xl' : 'text-[28px] sm:text-5xl short:text-3xl'}`}
                            />
                        </>
                    ) : (
                        <>
                            <h1 className='font-montserrat font-bold leading-tight text-[28px] sm:text-5xl short:text-3xl'>Ready to join?</h1>
                            <p className='mt-2 font-inter text-[13px] sm:text-sm text-white/80 break-all'>{roomCode}</p>
                        </>
                    )}
                </div>

                {/* The wave rests in the middle, and makes room when your camera is on. */}
                <div className='flex-1 min-h-0 flex flex-col items-center px-4 pt-10 pb-5 short:pt-6 short:pb-2'>
                    <div className='flex-1' />
                    <VoiceWave
                        track={micTrack}
                        busy={creating}
                        onVoice={setVoice}
                        className={`lobby-wave shrink-0 ${camOn ? 'is-small' : ''} ${camOn && !micOn && !creating ? 'opacity-0' : ''}`}
                    />
                    <div className={`lobby-space ${camOn ? 'is-closed' : ''}`} />
                    <p role='status' className={`mt-5 short:mt-2 min-h-6 max-w-[440px] text-center font-inter text-sm sm:text-base ${error ? 'rounded-2xl bg-black/80 px-4 py-2 text-red-300' : 'text-white/85'}`}>
                        {error || (creating ? 'Opening your mawiid…' : hint)}
                    </p>
                </div>

                <div className='shrink-0 grid gap-4 wide:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center justify-items-center px-4 sm:px-6 pb-5 sm:pb-6 short:pb-3'>
                    <div role='group' aria-label='Microphone, camera and sound' className={`${GROUP} wide:order-2`}>
                        <ControlButton label={micOn ? 'Turn microphone off' : 'Turn microphone on'} onClick={toggleMic} tone={micOn ? 'normal' : 'off'}>
                            {micOn ? icons.micOnIcon(22, 22, 2) : icons.micOffIcon(22, 22, 2)}
                        </ControlButton>
                        <DeviceArrow className='flex' kind='audioinput' open={deviceMenu?.kind === 'audioinput'} onClick={handleDeviceClick} />
                        <ControlButton label={camOn ? 'Turn camera off' : 'Turn camera on'} onClick={toggleCam} tone={camOn ? 'normal' : 'off'}>
                            {camOn ? icons.camOnIcon(22, 22, 2) : icons.camOffIcon(22, 22, 2)}
                        </ControlButton>
                        <DeviceArrow className='flex' kind='videoinput' open={deviceMenu?.kind === 'videoinput'} onClick={handleDeviceClick} />
                        <ControlButton label={isDeafened ? 'Undeafen (join with sound)' : 'Deafen (join without sound)'} onClick={toggleDeafen} tone={isDeafened ? 'off' : 'normal'}>
                            {isDeafened ? icons.speakerOffIcon(22, 22, 2) : icons.speakerIcon(22, 22, 2)}
                        </ControlButton>
                        <DeviceArrow className='flex' kind='audiooutput' open={deviceMenu?.kind === 'audiooutput'} onClick={handleDeviceClick} />
                    </div>

                    <button
                        type='submit'
                        disabled={creating}
                        className={`wide:order-3 wide:justify-self-end h-14 short:h-12 w-full max-w-[360px] wide:w-auto wide:px-9 short:px-5 whitespace-nowrap rounded-full font-montserrat font-bold text-base short:text-sm transition-colors duration-300 active:scale-[0.98] disabled:cursor-wait ${flooded
                            ? 'bg-white text-black hover:bg-white/90'
                            : 'bg-primary-blue_accent text-white hover:bg-blue-500'}`}
                    >
                        {creating ? 'Creating…' : isCreator ? 'Create the mawiid' : 'Join the mawiid'}
                    </button>

                    <button
                        type='button'
                        onClick={() => setBriefOpen(true)}
                        className='wide:order-1 wide:justify-self-start max-w-full min-w-0 overflow-hidden flex items-center gap-3 rounded-full bg-black/35 hover:bg-black/55 py-2 short:py-1.5 pl-2 pr-5 text-left transition-colors'
                    >
                        <AnisMark size={38} />
                        <span className='min-w-0'>
                            <span className='block font-montserrat text-sm font-semibold truncate'>{anisBrief.items.length ? 'Anis is briefed' : <>Brief Anis<span className='short:hidden'> (optional)</span></>}</span>
                            <span className='block short:hidden font-inter text-[13px] text-white/75 truncate'>{briefSummary(anisBrief)}</span>
                        </span>
                    </button>
                </div>
            </form>

            {deviceMenu && (
                <DeviceMenu
                    key={deviceMenu.kind}
                    kind={deviceMenu.kind}
                    devices={devices[deviceMenu.kind]}
                    activeId={activeDevices[deviceMenu.kind]}
                    position={deviceMenu}
                    onSelect={selectDevice}
                    onClose={closeDeviceMenu}
                />
            )}
            {briefOpen && (
                <AnisBriefDialog
                    value={anisBrief}
                    onClose={closeBrief}
                    onSave={(brief) => {
                        setAnisBrief(cleanBrief(brief))
                        closeBrief()
                    }}
                />
            )}
        </div>
    )
}
