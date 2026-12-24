import { useCallback, useEffect, useRef, useState } from 'react'
import { useDeviceList } from '../../../hooks/useDeviceList'
import { createRoomSounds } from '../../../lib/roomSounds'

// The names the meeting page uses for each kind of device.
const FIELD = { audioinput: 'audio', videoinput: 'video', audiooutput: 'speaker' }
const NAME = { audioinput: 'microphone', videoinput: 'camera' }

const capture = async (kind, deviceId) => {
    const picked = deviceId ? { deviceId: { exact: deviceId } } : {}
    const stream = await navigator.mediaDevices.getUserMedia(kind === 'audioinput'
        ? { audio: deviceId ? picked : true }
        // The preview fills the page.
        : { video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...picked } })
    return stream.getTracks()[0]
}

// The microphone and camera before joining. Each is asked for only when it is turned on, and
// both are let go when leaving the page: the meeting opens its own.
export function useMediaDevices() {
    const { devices, refresh } = useDeviceList()
    const [tracks, setTracks] = useState({ audioinput: null, videoinput: null })
    // Deafened: join without hearing the meeting.
    const [isDeafened, setIsDeafened] = useState(false)
    const [selectedDevices, setSelectedDevices] = useState({ audio: '', video: '', speaker: '' })
    const [mediaError, setMediaError] = useState('')
    const tracksRef = useRef({ audioinput: null, videoinput: null })
    const pendingRef = useRef({})
    const aliveRef = useRef(true)
    const soundsRef = useRef(null)

    const setTrack = useCallback((kind, track) => {
        tracksRef.current[kind]?.stop()
        tracksRef.current[kind] = track
        if (aliveRef.current)
            setTracks({ ...tracksRef.current })
    }, [])

    // Turns the device on, or moves to another one. False if it could not be used.
    const start = useCallback(async (kind, deviceId, failure) => {
        // The browser is still asking about it.
        if (pendingRef.current[kind])
            return false
        if (!navigator.mediaDevices?.getUserMedia) {
            setMediaError(`This browser can’t use your ${NAME[kind]} here. You can still join.`)
            return false
        }
        pendingRef.current[kind] = true
        try {
            const track = await capture(kind, deviceId)
            // Left the page while the browser was asking.
            if (!aliveRef.current) {
                track.stop()
                return false
            }
            // Unplugged, or taken away in the browser's settings.
            track.onended = () => {
                if (tracksRef.current[kind] !== track)
                    return
                setTrack(kind, null)
                setMediaError(`Your ${NAME[kind]} was disconnected.`)
            }
            setTrack(kind, track)
            refresh()
            return true
        } catch {
            setMediaError(failure)
            return false
        } finally {
            pendingRef.current[kind] = false
        }
    }, [refresh, setTrack])

    const toggle = (kind) => {
        setMediaError('')
        if (tracksRef.current[kind])
            return setTrack(kind, null)
        return start(kind, selectedDevices[FIELD[kind]], `We couldn’t open your ${NAME[kind]}. Allow it in your browser, or join with it off.`)
    }

    const selectDevice = async (kind, deviceId) => {
        setMediaError('')
        if (tracksRef.current[kind] && !await start(kind, deviceId, `We couldn’t switch to that ${NAME[kind]}.`))
            return
        setSelectedDevices((prev) => ({ ...prev, [FIELD[kind]]: deviceId }))
        if (kind === 'audiooutput' && !isDeafened) {
            // The meeting's own chime, so you hear which speaker it is.
            soundsRef.current ??= createRoomSounds()
            await soundsRef.current.setSpeaker(deviceId)
            soundsRef.current.play('joined')
        }
    }

    useEffect(() => {
        aliveRef.current = true
        // Named already if the browser was allowed to use them before.
        refresh()

        const stopAll = () => {
            setTrack('audioinput', null)
            setTrack('videoinput', null)
        }
        window.addEventListener('pagehide', stopAll)
        return () => {
            aliveRef.current = false
            window.removeEventListener('pagehide', stopAll)
            stopAll()
            soundsRef.current?.close()
            soundsRef.current = null
        }
    }, [refresh, setTrack])

    return {
        micTrack: tracks.audioinput,
        camTrack: tracks.videoinput,
        isDeafened,
        devices,
        selectedDevices,
        // The one in use, also when nothing was picked.
        activeDevices: {
            audioinput: selectedDevices.audio || tracks.audioinput?.getSettings().deviceId,
            videoinput: selectedDevices.video || tracks.videoinput?.getSettings().deviceId,
            audiooutput: selectedDevices.speaker,
        },
        toggleMic: () => toggle('audioinput'),
        toggleCam: () => toggle('videoinput'),
        toggleDeafen: () => setIsDeafened((prev) => !prev),
        selectDevice,
        refreshDevices: refresh,
        mediaError,
    }
}
