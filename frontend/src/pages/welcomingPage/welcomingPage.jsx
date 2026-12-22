import { useMemo, useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, ApiError, errorMessage } from '../../services/api'
import { useAuth } from '../../hooks/useAuth'
import { notify } from '../../services/notifications'
import * as icons from '../../assets/icons'
import ControlsButtons from '../../components/controlButtons'
import DeviceSelect from './components/DeviceSelect'
import { useMediaDevices } from './hooks/useMediaDevices'
import AnisMark from '../../components/anis/AnisMark'
import AnisBriefDialog from '../../components/anis/AnisBriefDialog'
import { EMPTY_BRIEF, cleanBrief, loadBrief, saveBrief } from '../../lib/anis'

export default function WelcomingPage() {
    const location = useLocation()
    const navigate = useNavigate()
    const [actionError, setActionError] = useState('')
    const [creating, setCreating] = useState(false)
    const { user } = useAuth()
    const isCreator = useMemo(() => location.state?.isCreator === true, [location.state])
    // The brief for Anis, the meeting copilot. A known meeting may already have one.
    const [anisBrief, setAnisBrief] = useState(() => (!isCreator && location.state?.roomCode && loadBrief(location.state.roomCode)) || EMPTY_BRIEF)
    const [briefOpen, setBriefOpen] = useState(false)

    const {
        videoRef,
        isCamActive,
        isMicActive,
        isDeafened,
        micPermission,
        camPermission,
        devices,
        selectedDevices,
        handleCamClick,
        handleMicClick,
        handleDeafenClick,
        handleVideoChange,
        handleAudioChange,
        handleSpeakerChange,
        mediaError,
    } = useMediaDevices()

    const meetingMediaState = useMemo(() => ({
        micPermission,
        camPermission,
        isMicActive,
        isCamActive,
        isDeafened,
        selectedDevices,
    }), [micPermission, camPermission, isMicActive, isCamActive, isDeafened, selectedDevices])

    useEffect(() => {
        if (!mediaError) return
        notify.warning(mediaError, { dedupKey: `media-err:${mediaError}` })
    }, [mediaError])

    const handleJoinMeet = async () => {
        setActionError('')

        if (isCreator) {
            setCreating(true)
            try {
                const room = await notify.promise(
                    api.createRoom(user?.user_first_name ? `${user.user_first_name}'s mawiid` : 'New mawiid'),
                    {
                        loading: 'Creating your mawiid…',
                        success: 'Mawiid created successfully!',
                        error: (err) => err instanceof ApiError && err.code === 'forbidden'
                            ? 'Your account is not allowed to create a mawiid. Join an existing one with its code.'
                            : errorMessage(err),
                    }
                )
                navigate(`/meet/${room.room_uid}`, { state: { mediaState: meetingMediaState, anisBrief } })
            } catch (err) {
                setActionError(err instanceof ApiError && err.code === 'forbidden'
                    ? 'Your account is not allowed to create a mawiid. Join an existing one with its code.'
                    : errorMessage(err))
                setCreating(false)
            }
            return
        }

        const joinedRoomCode = location.state?.roomCode
        if (!joinedRoomCode) {
            const msg = 'Missing room code. Please join from the landing page.'
            setActionError(msg)
            notify.warning(msg)
            return
        }

        if (anisBrief.items.length)
            saveBrief(joinedRoomCode, anisBrief)
        navigate(`/meet/${joinedRoomCode}`, { state: { mediaState: meetingMediaState, anisBrief } })
    }

    return (
        <div className='relative min-h-screen w-full flex flex-col bg-black items-center justify-center px-4 sm:px-6 py-12 gap-8 overflow-x-hidden'>
            <h1 className='absolute top-2 sm:top-6 lg:top-8 w-full text-center text-5xl sm:text-7xl md:text-[110px] lg:text-[160px] xl:text-[200px] font-bold text-white/20 select-none pointer-events-none leading-none tracking-wider'>
                MAWIID
            </h1>
            <div className='relative z-10 flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 w-full max-w-6xl mt-12 sm:mt-16 lg:mt-24'>
                <div className='flex flex-col items-center w-full max-w-[680px]'>
                    <div className='relative w-full aspect-video rounded-2xl bg-gray-900 border border-white/20 overflow-hidden shadow-2xl flex items-center justify-center'>
                        <video ref={videoRef} autoPlay muted playsInline className='w-full h-full object-cover' />
                        <div className='absolute bottom-4 left-0 right-0 flex justify-center'>
                            <ControlsButtons
                                buttons={[
                                    { icon: isMicActive ? icons.micOnIcon() : icons.micOffIcon(), onClick: handleMicClick, label: isMicActive ? 'Mute microphone' : 'Unmute microphone' },
                                    { icon: isCamActive ? icons.camOnIcon() : icons.camOffIcon(), onClick: handleCamClick, label: isCamActive ? 'Turn off camera' : 'Turn on camera' },
                                    { icon: isDeafened ? icons.speakerOffIcon(30, 30) : icons.speakerIcon(30, 30), onClick: handleDeafenClick, label: isDeafened ? 'Undeafen (join with sound)' : 'Deafen (join without sound)' },
                                ]}
                            />
                        </div>
                    </div>
                    <div className='mt-6 flex flex-wrap justify-center gap-3 w-full'>
                        <DeviceSelect icon={icons.micOnIcon(20, 20)} placeholder='Audio Devices' value={selectedDevices.audio} onChange={handleAudioChange} disabled={!micPermission} deviceList={devices.audio} />
                        <DeviceSelect icon={icons.speakerIcon(26, 20)} placeholder='Speaker Devices' value={selectedDevices.speaker} onChange={handleSpeakerChange} disabled={!micPermission} deviceList={devices.speakers} />
                        <DeviceSelect icon={icons.camOnIcon(26, 20)} placeholder='Video Devices' value={selectedDevices.video} onChange={handleVideoChange} disabled={!camPermission} deviceList={devices.video} />
                    </div>
                </div>
                <div className='flex flex-col items-center lg:items-start text-center lg:text-left max-w-md w-full px-2'>
                    <p className='text-white text-base sm:text-lg lg:text-[20px] tracking-wide inter my-4 lg:my-6 leading-relaxed'>
                        Welcome to your meeting in Mawiid! Let&apos;s get started and make this session productive.
                    </p>
                    <button className='montserrat-500 border border-[#FFFFFF4D] bg-[#2346FA] hover:bg-blue-500 cursor-pointer px-8 rounded-full w-full sm:w-[250px] h-[55px] sm:h-[60px] flex justify-center items-center transition-all duration-200 mt-4 sm:mt-6 lg:mt-10 text-white text-base sm:text-[19px] font-semibold shadow-lg hover:shadow-blue-500/25 disabled:opacity-60 disabled:cursor-not-allowed' onClick={handleJoinMeet} disabled={creating}>
                        {creating ? 'Creating…' : isCreator ? 'Create the mawiid' : 'Join the mawiid'}
                    </button>
                    <button
                        type='button'
                        onClick={() => setBriefOpen(true)}
                        className='mt-4 w-full sm:w-[250px] flex items-center gap-3 rounded-[20px] border border-white/15 hover:border-white/30 hover:bg-white/[0.04] px-4 py-3 text-left transition-colors cursor-pointer'
                    >
                        <AnisMark size={30} />
                        <span className='flex-1 min-w-0'>
                            <span className='block font-montserrat text-[13px] font-semibold text-white'>
                                {anisBrief.items.length ? 'Anis is briefed' : 'Brief Anis'}
                            </span>
                            <span className='block font-inter text-[11px] text-white/45 truncate'>
                                {anisBrief.items.length
                                    ? `${anisBrief.items.length} point${anisBrief.items.length > 1 ? 's' : ''} · ${anisBrief.minutes} min${anisBrief.items.some((item) => item.critical) ? ` · ${anisBrief.items.filter((item) => item.critical).length} critical` : ''}`
                                    : 'Optional · your live meeting copilot'}
                            </span>
                        </span>
                        <span className='font-montserrat text-[11px] font-semibold text-white/50'>{anisBrief.items.length ? 'Edit' : 'Add'}</span>
                    </button>
                    {mediaError && <p className='mt-4 text-red-400 text-sm'>{mediaError}</p>}
                    {actionError && <p className='mt-2 text-red-400 text-sm'>{actionError}</p>}
                </div>
            </div>
            {briefOpen && (
                <AnisBriefDialog
                    value={anisBrief}
                    onClose={() => setBriefOpen(false)}
                    onSave={(brief) => {
                        setAnisBrief(cleanBrief(brief))
                        setBriefOpen(false)
                    }}
                />
            )}
        </div>
    )
}
