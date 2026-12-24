import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import GlassSurface from '../../../components/GlassSurface'
import { copyText } from '../../../lib/utils'
import { notify } from '../../../services/notifications'
import * as icons from '../../../assets/icons'
import { BiCheck, BiChevronUp, BiDotsHorizontalRounded, BiGridAlt, BiUserVoice } from 'react-icons/bi'
import DeviceMenu, { DEVICE_TEXT, deviceHint } from './DeviceMenu'
import { useDeviceList } from '../../../hooks/useDeviceList'
import { currentDevice } from '../../../lib/devices'
import AzimuthMark from '../../../components/azimuth/AzimuthMark'

// The languages the AI translation worker handles (services/ai/README.md).
const LANGUAGE_CODES = {
  English: 'en',
  Arabic: 'ar',
  'Darija (Moroccan Arabic)': 'ar-MA',
  French: 'fr',
  // 'Chinese (Simplified)': 'zh-CN',
  // 'Chinese (Traditional)': 'zh-TW',
}
// The worker detects the language each person speaks, Darija included, so only the
// caption language is picked.

const REACTIONS = ['👍', '👏', '😂', '❤️', '🎉', '😮']

// A pill that groups related controls. Phones get 40px buttons, larger screens 44px.
export const GROUP = 'h-12 flex items-center gap-0.5 sm:gap-1.5 md:gap-2.5 px-1 sm:px-2 md:px-2.5 rounded-full bg-[#444446]/90 shrink-0'

const TONES = {
  normal: 'text-white hover:bg-white/10',
  off: 'text-red-400 hover:bg-white/10',
  on: 'bg-white text-black hover:bg-white/90',
  hand: 'text-yellow-300 bg-white/10 hover:bg-white/15',
}

export function ControlButton({ label, onClick, tone = 'normal', pressed, expanded, controls, buttonRef, className = 'flex', children }) {
  return (
    <button
      ref={buttonRef}
      type='button'
      onClick={onClick || undefined}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-controls={controls}
      className={`${className} w-10 h-10 sm:w-9 sm:h-9 md:w-10 md:h-10 items-center justify-center rounded-full transition active:scale-90 cursor-pointer [&_svg]:w-[21px] [&_svg]:h-[21px] sm:[&_svg]:w-[22px] sm:[&_svg]:h-[22px] ${TONES[tone]}`}
    >
      {children}
    </button>
  )
}

// The arrow beside the mic, camera and sound buttons: which device to use. In the meeting,
// phones have the same choice in the More sheet.
export function DeviceArrow({ kind, open, onClick, className = 'hidden md:flex' }) {
  return (
    <button
      type='button'
      data-device-arrow={kind}
      onClick={(event) => onClick(kind, event)}
      aria-label={`Choose ${DEVICE_TEXT[kind].name.toLowerCase()}`}
      title={`Choose ${DEVICE_TEXT[kind].name.toLowerCase()}`}
      aria-expanded={open}
      aria-controls={open ? 'meet-device-menu' : undefined}
      className={`${className} w-5 h-9 -ml-1 items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer ${open ? 'bg-white/10 text-white' : ''}`}
    >
      <BiChevronUp className='w-4 h-4' />
    </button>
  )
}

function SheetDevice({ kind, icon, devices, activeId, onSelect }) {
  const hint = deviceHint(kind, devices)
  return (
    <label className='flex items-center gap-4 px-2 py-1.5'>
      <span className='w-6 flex justify-center text-white/75'>{icon}</span>
      <span className='sr-only'>{DEVICE_TEXT[kind].name}</span>
      {hint
        ? <span className='flex-1 text-[13px] leading-snug text-white/55'>{hint}</span>
        : (
          <select
            value={currentDevice(devices, activeId)}
            onChange={(event) => onSelect(kind, event.target.value)}
            className='flex-1 min-w-0 h-10 rounded-xl bg-white/[0.08] px-3 text-base text-white truncate'
          >
            {devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId} className='bg-black'>
                {device.label || `${DEVICE_TEXT[kind].name} ${index + 1}`}
              </option>
            ))}
          </select>
        )}
    </label>
  )
}

function SideButton({ label, onClick, children }) {
  return (
    <GlassSurface width='auto' height='auto' borderRadius={999} backgroundOpacity={0.12} blur={12} className='shadow-lg shrink-0'>
      <button
        type='button'
        onClick={onClick}
        title={label}
        aria-label={label}
        className='w-10 h-10 text-white hover:scale-110 active:scale-90 transition cursor-pointer flex items-center justify-center'
      >
        {children}
      </button>
    </GlassSurface>
  )
}

function SheetRow({ icon, label, onClick }) {
  return (
    <button
      type='button'
      onClick={onClick}
      className='w-full h-12 flex items-center gap-4 px-2 rounded-xl text-[15px] text-white/90 hover:bg-white/8 active:bg-white/10 transition-colors cursor-pointer text-left'
    >
      <span className='w-6 flex justify-center text-white/75'>{icon}</span>
      {label}
    </button>
  )
}

function LeaveIcon() {
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='2.2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
      className='w-5 h-5 md:w-[22px] md:h-[22px] rotate-[135deg]'
    >
      <path stroke='none' d='M0 0h24v24H0z' fill='none' />
      <path d='M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2' />
    </svg>
  )
}

export default function MeetControls({
  fullScreen,
  setFullScreen,
  layout = 'grid',
  onLayoutChange,
  micOn = false,
  camOn = false,
  handRaised = false,
  language = '',
  onMicToggle,
  onCamToggle,
  deafened = false,
  onDeafenToggle,
  activeDevices = {},
  onDeviceSelect,
  onScreenShareToggle,
  onHandToggle,
  translationEnabled = false,
  onTranslationToggle,
  onLanguageChange,
  onReaction,
  onLeave,
  roomCode = '',
  // Phones where the header has no room for Azimuth's button get it here.
  onAzimuth,
}) {
  const [translating, set_translating] = useState(false)
  const [reacting, set_reacting] = useState(false)
  const [reaction_pos, set_reaction_pos] = useState({ x: 0, y: 0 })
  const [copied, set_copied] = useState(false)
  const [menu_pos, set_menu_pos] = useState({ x: 0, y: 0 })
  const [picked_language, set_picked_language] = useState('')
  const [more_open, set_more_open] = useState(false)
  // { kind, x, y } of the open device list.
  const [device_menu, set_device_menu] = useState(null)
  const { devices, refresh: refresh_devices } = useDeviceList()
  const close_device_menu = useCallback(() => set_device_menu(null), [])
  const more_button_ref = useRef(null)
  const sheet_first_ref = useRef(null)

  const navigate = useNavigate()
  const languages = Object.keys(LANGUAGE_CODES)
  const language_name = (code) =>
    languages.find((name) => LANGUAGE_CODES[name] === code) ||
    languages.find((name) => LANGUAGE_CODES[name] === code.split('-')[0]) ||
    'English'
  const curr_language = picked_language || language_name(language)
  const room_id = roomCode

  // Phones rarely support screen sharing, so the sheet offers it only where it works.
  const can_share_screen =
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'

  const open_more = () => {
    set_translating(false)
    set_reacting(false)
    refresh_devices()
    set_more_open((prev) => !prev)
  }

  const close_more = (refocus = true) => {
    set_more_open(false)
    if (refocus) more_button_ref.current?.focus()
  }

  // While the sheet is open, Escape closes it and Tab stays inside it.
  useEffect(() => {
    if (!more_open) return
    sheet_first_ref.current?.focus()
    const handle_key = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close_more()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...(document.getElementById('meet-more-sheet')?.querySelectorAll('button, select') || [])].filter((item) => item.offsetParent)
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (!items.includes(document.activeElement)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handle_key, true)
    return () => document.removeEventListener('keydown', handle_key, true)
  }, [more_open])

  // The sheet is for phones and narrow windows: close it if the window grows past that layout.
  useEffect(() => {
    if (!more_open) return
    const wide = window.matchMedia('(min-width: 768px)')
    const handle_change = () => wide.matches && set_more_open(false)
    wide.addEventListener('change', handle_change)
    return () => wide.removeEventListener('change', handle_change)
  }, [more_open])

  useEffect(() => {
    if (!translating) return
    const handle_screen_click = () => set_translating(false)
    window.addEventListener('click', handle_screen_click)
    return () => window.removeEventListener('click', handle_screen_click)
  }, [translating])

  useEffect(() => {
    if (!reacting) return
    const handle_screen_click = () => set_reacting(false)
    window.addEventListener('click', handle_screen_click)
    return () => window.removeEventListener('click', handle_screen_click)
  }, [reacting])

  // Not stopped from bubbling: that click closes the other menus.
  const handle_device_click = (kind, e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    refresh_devices()
    set_device_menu(device_menu?.kind === kind ? null : { kind, x: rect.left + rect.width / 2, y: rect.top })
  }

  const handle_reaction_click = (e) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    set_reaction_pos({
      x: rect.left + rect.width / 2,
      y: rect.top,
    })
    set_translating(false)
    set_device_menu(null)
    set_reacting((prev) => !prev)
  }

  const handle_translate_click = (e) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    set_menu_pos({
      x: rect.left + rect.width / 2,
      y: rect.top,
    })
    set_reacting(false)
    set_device_menu(null)
    set_translating((prev) => !prev)
  }

  const handle_language_change = (name) => {
    set_picked_language(name)
    onLanguageChange?.(LANGUAGE_CODES[name])
  }

  // The sheet's button turns into "Copied", so it needs no toast on top of it.
  const handle_copy_click = async (show_toast = true) => {
    if (!room_id) return
    try {
      await copyText(room_id)
      set_copied(true)
      if (show_toast) notify.success('Meeting code copied')
      setTimeout(() => set_copied(false), 1800)
    } catch (error) {
      console.error('Failed to copy meeting code:', error)
      notify.error('Could not copy the meeting code.')
    }
  }

  const popup_x =
    typeof window !== 'undefined'
      ? Math.min(Math.max(menu_pos.x, 110), window.innerWidth - 110)
      : menu_pos.x

  const next_layout_label = layout === 'speaker' ? 'Show everyone in a grid' : 'Feature whoever is talking'
  const fullscreen_label = fullScreen ? 'Exit full screen' : 'Full screen'
  const leave = onLeave || (() => navigate('/'))

  return (
    <>
      <footer
        className={`h-16 sm:h-20 flex md:grid md:grid-cols-[minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center justify-center px-2 sm:px-4 md:px-3 lg:px-6 ${
          fullScreen
            ? 'fixed bottom-0 left-0 right-0 z-40 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] sm:pb-5 bg-gradient-to-t from-black/85 via-black/50 to-transparent'
            : 'shrink-0 pb-[env(safe-area-inset-bottom,0px)] sm:pb-0 mb-2 sm:mb-3'
        }`}
      >
        {/* Meeting code: on phones it lives in the More sheet, where it has room. */}
        <div className='hidden md:flex items-center justify-start min-w-0 lg:pr-2'>
          {!fullScreen && room_id && (
            <button
              type='button'
              onClick={() => handle_copy_click()}
              title={`Copy meeting code ${room_id}`}
              aria-label='Copy meeting code'
              className='group flex items-center gap-2 min-w-0 max-w-full h-10 px-2.5 lg:pl-3.5 lg:pr-3 rounded-full border border-white/12 hover:bg-white/8 text-white font-montserrat text-sm transition-colors cursor-pointer'
            >
              <span className='hidden lg:inline text-white/55 shrink-0'>Code</span>
              <span className='hidden lg:inline truncate text-white/90 font-medium'>{room_id}</span>
              <span className='shrink-0 text-white/60 group-hover:text-white transition-colors'>
                {copied ? <BiCheck className='w-[18px] h-[18px]' /> : icons.copyIcon(18, 18, 1.6)}
              </span>
            </button>
          )}
        </div>

        <div className='flex items-center justify-center min-w-0'>
          <GlassSurface
            width='auto'
            height='auto'
            borderRadius={999}
            backgroundOpacity={0.16}
            blur={14}
            brightness={45}
            className='shadow-[0_8px_32px_0_rgba(0,0,0,0.37)]'
          >
            <div className='flex items-center gap-1.5 sm:gap-2 p-1'>
              <div className={GROUP}>
                <ControlButton
                  label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                  onClick={onMicToggle}
                  tone={micOn ? 'normal' : 'off'}
                >
                  {micOn ? icons.micOnIcon(22, 22, 2) : icons.micOffIcon(22, 22, 2)}
                </ControlButton>
                <DeviceArrow kind='audioinput' open={device_menu?.kind === 'audioinput'} onClick={handle_device_click} />
                <ControlButton
                  label={camOn ? 'Turn off camera' : 'Turn on camera'}
                  onClick={onCamToggle}
                  tone={camOn ? 'normal' : 'off'}
                >
                  {camOn ? icons.camOnIcon(22, 22, 2) : icons.camOffIcon(22, 22, 2)}
                </ControlButton>
                <DeviceArrow kind='videoinput' open={device_menu?.kind === 'videoinput'} onClick={handle_device_click} />
                <ControlButton
                  label={deafened ? 'Undeafen (turn meeting sound on)' : 'Deafen (turn meeting sound off)'}
                  onClick={onDeafenToggle}
                  tone={deafened ? 'off' : 'normal'}
                  className='hidden min-[360px]:flex'
                >
                  {deafened ? icons.speakerOffIcon(22, 22, 2) : icons.speakerIcon(22, 22, 2)}
                </ControlButton>
                <DeviceArrow kind='audiooutput' open={device_menu?.kind === 'audiooutput'} onClick={handle_device_click} />
                <ControlButton
                  label='Captions and translation'
                  onClick={handle_translate_click}
                  tone={translationEnabled ? 'on' : 'normal'}
                  expanded={translating}
                >
                  {icons.translateIcon(22, 22, 2)}
                </ControlButton>
                <ControlButton
                  label='Reactions'
                  onClick={handle_reaction_click}
                  expanded={reacting}
                  className='hidden md:flex'
                >
                  {icons.emojiIcon(22, 22, 1.8)}
                </ControlButton>
              </div>

              <div className={GROUP}>
                <ControlButton label='Share screen' onClick={onScreenShareToggle} className='hidden md:flex'>
                  {icons.shareScreenIcon(22, 22, 2)}
                </ControlButton>
                <ControlButton
                  label={handRaised ? 'Lower hand' : 'Raise hand'}
                  onClick={onHandToggle}
                  tone={handRaised ? 'hand' : 'normal'}
                  pressed={handRaised}
                >
                  {icons.raiseHandIcon(22, 22, 2)}
                </ControlButton>
                <ControlButton
                  label='More options'
                  onClick={open_more}
                  expanded={more_open}
                  controls='meet-more-sheet'
                  buttonRef={more_button_ref}
                  className='md:hidden'
                >
                  <BiDotsHorizontalRounded />
                </ControlButton>
              </div>

              <button
                type='button'
                onClick={leave}
                aria-label='Leave call'
                title='Leave call'
                className='h-12 flex items-center justify-center px-4 sm:px-5 md:px-6 rounded-full bg-[#ea2d24] hover:bg-[#d01f17] text-white transition hover:scale-105 active:scale-95 cursor-pointer shrink-0 shadow-md'
              >
                <LeaveIcon />
              </button>
            </div>
          </GlassSurface>
        </div>

        <div className='hidden md:flex items-center justify-end gap-2 min-w-0 pl-2'>
          {onLayoutChange && (
            <SideButton
              label={next_layout_label}
              onClick={() => onLayoutChange(layout === 'speaker' ? 'grid' : 'speaker')}
            >
              {/* The icon shows the layout a click switches to. */}
              {layout === 'speaker' ? <BiGridAlt className='w-5 h-5' /> : <BiUserVoice className='w-5 h-5' />}
            </SideButton>
          )}
          <SideButton label={fullscreen_label} onClick={() => setFullScreen(!fullScreen)}>
            {fullScreen ? icons.minimizeIcon(20, 20) : icons.maximizeIcon(20, 20)}
          </SideButton>
        </div>
      </footer>

      {more_open && (
        <div className='md:hidden fixed inset-0 z-[66]'>
          <div className='absolute inset-0 bg-black/55 more-fade' onClick={() => close_more()} aria-hidden='true' />
          <div
            id='meet-more-sheet'
            role='dialog'
            aria-modal='true'
            aria-label='More options'
            className='more-rise absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-[24px] bg-[#161616] border-t border-white/10 text-white font-inter px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] shadow-[0_-12px_40px_rgba(0,0,0,0.5)]'
          >
            <div className='mx-auto mb-3 h-1 w-9 rounded-full bg-white/20' aria-hidden='true' />

            <div className='flex items-center justify-between gap-1 mb-2' role='group' aria-label='Send a reaction'>
              {REACTIONS.map((reaction, i) => (
                <button
                  key={reaction}
                  ref={i === 0 ? sheet_first_ref : undefined}
                  type='button'
                  aria-label={`React ${reaction}`}
                  onClick={() => {
                    onReaction?.(reaction)
                    close_more()
                  }}
                  className='flex-1 h-12 rounded-2xl text-[26px] leading-none flex items-center justify-center hover:bg-white/8 active:scale-90 transition cursor-pointer'
                >
                  {reaction}
                </button>
              ))}
            </div>

            <div className='border-t border-white/8 py-1.5'>
              {onAzimuth && (
                <SheetRow
                  icon={<AzimuthMark size={24} />}
                  label='Ask Azimuth'
                  onClick={() => {
                    close_more()
                    onAzimuth()
                  }}
                />
              )}
              {can_share_screen && (
                <SheetRow
                  icon={icons.shareScreenIcon(22, 22, 2)}
                  label='Share screen'
                  onClick={() => {
                    close_more()
                    onScreenShareToggle?.()
                  }}
                />
              )}
              {onLayoutChange && (
                <SheetRow
                  icon={layout === 'speaker' ? <BiGridAlt className='w-[22px] h-[22px]' /> : <BiUserVoice className='w-[22px] h-[22px]' />}
                  label={next_layout_label}
                  onClick={() => {
                    close_more()
                    onLayoutChange(layout === 'speaker' ? 'grid' : 'speaker')
                  }}
                />
              )}
              <SheetRow
                icon={fullScreen ? icons.minimizeIcon(22, 22) : icons.maximizeIcon(22, 22)}
                label={fullscreen_label}
                onClick={() => {
                  close_more()
                  setFullScreen(!fullScreen)
                }}
              />
            </div>

            <div className='border-t border-white/8 py-1.5' role='group' aria-label='Devices'>
              {/* The smallest phones have no room for its button in the bar. */}
              <div className='min-[360px]:hidden'>
                <SheetRow
                  icon={deafened ? icons.speakerOffIcon(22, 22, 2) : icons.speakerIcon(22, 22, 2)}
                  label={deafened ? 'Turn meeting sound on' : 'Turn meeting sound off'}
                  onClick={() => {
                    close_more()
                    onDeafenToggle?.()
                  }}
                />
              </div>
              <SheetDevice kind='audioinput' icon={icons.micOnIcon(22, 22, 2)} devices={devices.audioinput} activeId={activeDevices.audioinput} onSelect={onDeviceSelect} />
              <SheetDevice kind='videoinput' icon={icons.camOnIcon(22, 22, 2)} devices={devices.videoinput} activeId={activeDevices.videoinput} onSelect={onDeviceSelect} />
              <SheetDevice kind='audiooutput' icon={icons.speakerIcon(22, 22, 2)} devices={devices.audiooutput} activeId={activeDevices.audiooutput} onSelect={onDeviceSelect} />
            </div>

            {room_id && (
              <div className='mt-1 flex items-center gap-3 rounded-2xl bg-white/[0.06] pl-4 pr-1.5 py-1.5'>
                <div className='min-w-0 flex-1'>
                  <p className='text-[11px] uppercase tracking-[0.08em] text-white/45 font-montserrat'>Meeting code</p>
                  <p className='text-[13px] leading-snug text-white/90 break-all select-text'>{room_id}</p>
                </div>
                <button
                  type='button'
                  onClick={() => handle_copy_click(false)}
                  aria-label='Copy meeting code'
                  className={`shrink-0 h-10 px-4 rounded-full text-sm font-montserrat font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    copied ? 'bg-white text-black' : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  {copied ? <BiCheck className='w-[18px] h-[18px]' /> : icons.copyIcon(16, 16, 1.8)}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {device_menu && (
        <DeviceMenu
          key={device_menu.kind}
          kind={device_menu.kind}
          devices={devices[device_menu.kind]}
          activeId={activeDevices[device_menu.kind]}
          position={device_menu}
          onSelect={onDeviceSelect}
          onClose={close_device_menu}
        />
      )}

      {translating && (
        <div
          className='fixed w-56 sm:w-60 max-h-[70vh] overflow-y-auto rounded-3xl bg-black/60 backdrop-blur-xl border border-white/24 text-white font-inter z-[65] shadow-2xl'
          style={{
            left: popup_x,
            top: menu_pos.y - 12,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <button
            type='button'
            aria-pressed={translationEnabled}
            className='w-full flex items-center justify-between px-4 py-2.5 border-b border-white/24 text-sm sm:text-base font-medium hover:bg-white/10 cursor-pointer'
            onClick={() => onTranslationToggle?.()}
          >
            Live translation
            <span className={translationEnabled ? 'rounded-full bg-blue-600 px-2.5 py-0.5 text-xs' : 'rounded-full bg-white/20 px-2.5 py-0.5 text-xs'}>
              {translationEnabled ? 'On' : 'Off'}
            </span>
          </button>
          <div className='px-4 py-2 border-b border-white/24 text-sm sm:text-base text-white bg-white/20 flex items-center gap-2 font-medium'>
            {icons.translateIcon(24, 24, 1)} Show captions in
          </div>
          {languages.map((language_name) => (
            <button
              key={language_name}
              type='button'
              className={
                language_name === curr_language
                  ? 'w-full py-2 hover:bg-white/40 border-white/20 border-b last:border-b-0 text-white font-semibold text-sm sm:text-base bg-blue-600/50 cursor-default'
                  : 'w-full py-2 hover:bg-white/10 border-white/20 border-b last:border-b-0 text-sm sm:text-base cursor-pointer'
              }
              onClick={() => handle_language_change(language_name)}
            >
              {language_name}
            </button>
          ))}
        </div>
      )}

      {reacting && (
        <div
          className='fixed rounded-full bg-black/60 backdrop-blur-xl border border-white/24 z-[65] shadow-2xl flex items-center gap-1 px-2 py-1.5 max-w-[95vw]'
          style={{
            left:
              typeof window !== 'undefined'
                ? Math.min(Math.max(reaction_pos.x, 140), window.innerWidth - 140)
                : reaction_pos.x,
            top: reaction_pos.y - 12,
            transform: 'translate(-50%, -100%)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {REACTIONS.map((reaction) => (
            <button
              key={reaction}
              type='button'
              className='text-2xl leading-none p-1.5 rounded-full hover:bg-white/15 hover:scale-125 transition cursor-pointer'
              onClick={() => onReaction?.(reaction)}
              title={`React ${reaction}`}
            >
              {reaction}
            </button>
          ))}
        </div>
      )}

    </>
  )
}
