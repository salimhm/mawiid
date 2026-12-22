import { api } from './api'
import { logger } from './notifications/logger'

// Backend realtime socket (lobby events). Port of create_participant_socket
// from apps/backend/src/module/main/participants/participant.client.ts.
export const ROOM_SOCKET_EVENT = {
    knock: 'room.knock',
    admitted: 'room.admitted',
    timer: 'room.timer',
}

const PING_MS = 20000
const MAX_DELAY_MS = 30000

const isElapsed = (value) => value === null || (typeof value === 'number' && value >= 0)

export function createEventSocket({ onKnock, onAdmitted, onTimer } = {}) {
    const admittedWaiters = new Map()
    const watchedTimers = new Set()
    let socket = null
    let closed = false
    let attempt = 0
    let ping
    let retry

    const onEnvelope = (envelope) => {
        const data = envelope.data
        if (!data || typeof data.room_uid !== 'string')
            return

        if (envelope.type === ROOM_SOCKET_EVENT.knock && typeof data.user_id === 'number')
            onKnock?.(data)

        if (envelope.type === ROOM_SOCKET_EVENT.admitted) {
            onAdmitted?.(data)
            const waiters = admittedWaiters.get(data.room_uid)
            admittedWaiters.delete(data.room_uid)
            waiters?.forEach((resolve) => resolve())
        }

        if (envelope.type === ROOM_SOCKET_EVENT.timer && watchedTimers.has(data.room_uid) && isElapsed(data.room_elapsed_ms))
            onTimer?.(data)
    }

    const requestTimer = (room_uid) => {
        if (socket?.readyState === WebSocket.OPEN)
            socket.send(JSON.stringify({ type: ROOM_SOCKET_EVENT.timer, data: { room_uid } }))
    }

    const schedule = () => {
        clearInterval(ping)
        if (closed)
            return
        const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempt)
        attempt += 1
        retry = setTimeout(connect, delay)
    }

    async function connect() {
        if (closed)
            return
        try {
            const ticket = await api.eventTicket()
            if (closed)
                return
            const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
            const current = new WebSocket(`${protocol}://${window.location.host}/api/event/ws?ticket=${encodeURIComponent(ticket)}`)
            socket = current
            current.onopen = () => {
                attempt = 0
                logger.debug('EventSocket', 'Realtime socket connected')
                ping = setInterval(() => current.send('ping'), PING_MS)
                watchedTimers.forEach(requestTimer)
            }
            current.onmessage = (message) => {
                if (typeof message.data !== 'string' || message.data === 'pong')
                    return
                try {
                    const envelope = JSON.parse(message.data)
                    if (envelope?.version === 1 && typeof envelope.type === 'string')
                        onEnvelope(envelope)
                } catch {}
            }
            current.onclose = () => {
                if (socket === current)
                    schedule()
            }
        } catch {
            schedule()
        }
    }

    const waitAdmitted = (room_uid) => new Promise((resolve) => {
        const waiters = admittedWaiters.get(room_uid) ?? new Set()
        waiters.add(resolve)
        admittedWaiters.set(room_uid, waiters)
    })

    // Asks the backend for the room's timer now and after every reconnect.
    const watchTimer = (room_uid) => {
        watchedTimers.add(room_uid)
        requestTimer(room_uid)
        return () => watchedTimers.delete(room_uid)
    }

    const close = () => {
        closed = true
        clearInterval(ping)
        clearTimeout(retry)
        watchedTimers.clear()
        socket?.close()
        socket = null
    }

    connect()

    return { waitAdmitted, watchTimer, close }
}
