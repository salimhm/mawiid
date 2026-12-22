import { useEffect, useRef } from 'react'
import { BiCheck } from 'react-icons/bi'
import { canPickSpeaker, currentDevice } from '../../../lib/devices'

export const DEVICE_TEXT = {
  audioinput: { title: 'Microphone', name: 'Microphone', empty: 'Turn your microphone on once to choose which one to use.' },
  videoinput: { title: 'Camera', name: 'Camera', empty: 'Turn your camera on once to choose which one to use.' },
  audiooutput: { title: 'Speaker', name: 'Speaker', empty: 'Turn your microphone on once to choose a speaker.' },
}
const NO_SPEAKER = 'This browser plays sound on your system’s speaker. Change it in your computer’s sound settings.'

export const deviceHint = (kind, list) => {
  if (kind === 'audiooutput' && !canPickSpeaker())
    return NO_SPEAKER
  return list.length ? '' : DEVICE_TEXT[kind].empty
}

// The list that opens above a control: which microphone, camera or speaker to use.
export default function DeviceMenu({ kind, devices, activeId, position, onSelect, onClose }) {
  const menuRef = useRef(null)
  const { title, name } = DEVICE_TEXT[kind]
  const hint = deviceHint(kind, devices)
  const current = currentDevice(devices, activeId)

  useEffect(() => {
    const onClick = (event) => {
      // The arrows open, switch and close the menu themselves.
      if (!menuRef.current?.contains(event.target) && !event.target.closest?.('[data-device-arrow]'))
        onClose()
    }
    const onKey = (event) => {
      if (event.key === 'Escape')
        onClose()
    }
    window.addEventListener('click', onClick)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={menuRef}
      id='meet-device-menu'
      role='group'
      aria-label={title}
      className='meet-scrollbar fixed w-72 max-h-[60vh] overflow-y-auto rounded-3xl bg-black/75 backdrop-blur-xl border border-white/24 p-2 text-white font-inter z-[65] shadow-2xl'
      style={{
        left: Math.min(Math.max(position.x, 156), window.innerWidth - 156),
        top: position.y - 12,
        transform: 'translate(-50%, -100%)',
      }}
    >
      <p className='px-3 pt-1.5 pb-2 text-xs font-medium text-white/55'>{title}</p>
      {hint
        ? <p className='px-3 pb-2 text-sm leading-snug text-white/80'>{hint}</p>
        : devices.map((device, index) => (
          <button
            key={device.deviceId}
            type='button'
            aria-pressed={device.deviceId === current}
            onClick={() => {
              onSelect(kind, device.deviceId)
              onClose()
            }}
            className='w-full flex items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm hover:bg-white/10 cursor-pointer'
          >
            <BiCheck className={`w-5 h-5 shrink-0 ${device.deviceId === current ? '' : 'invisible'}`} aria-hidden='true' />
            <span className='min-w-0 break-words'>{device.label || `${name} ${index + 1}`}</span>
          </button>
        ))}
    </div>
  )
}
