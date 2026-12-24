import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BiCalendar, BiChevronDown, BiLogOut, BiUser } from 'react-icons/bi'
import { api } from '../../services/api'
import { useAuth } from '../../hooks/useAuth'
import { notify } from '../../services/notifications'
import { initials } from '../../lib/profile'

const ITEMS = [
  { to: '/profile', label: 'Profile', icon: BiUser },
  { to: '/meetings', label: 'My meetings', icon: BiCalendar },
]

const item = 'flex w-full items-center gap-3 px-4 h-11 text-left font-inter text-sm hover:bg-white/[0.08] focus:bg-white/[0.08] focus:outline-none cursor-pointer'

// The signed-in account menu: initials and name, opening Profile, My meetings and Sign out.
// Keyboard: Enter/Space/ArrowDown open it, arrows move, Escape closes and returns focus.
export default function UserMenu() {
  const { user, isSignedIn, logout } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)
  const menuId = useId()

  // A session started from a dev token has no user yet: fetch it once for the name.
  useEffect(() => {
    if (isSignedIn && !user) api.getMe().catch(() => {})
  }, [isSignedIn, user])

  useEffect(() => {
    if (!open) return
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    menuRef.current?.querySelector('[role="menuitem"]')?.focus()
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open])

  // A link was followed: close the menu.
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  const close = (focusButton = true) => {
    setOpen(false)
    if (focusButton) buttonRef.current?.focus()
  }

  const onMenuKey = (event) => {
    const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])]
    const index = items.indexOf(document.activeElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(index + 1) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(index - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items.at(-1)?.focus()
    } else if (event.key === 'Tab') {
      close(false)
    }
  }

  const signOut = async () => {
    setOpen(false)
    try {
      await logout()
      notify.info('You have been signed out.')
    } catch {
      notify.error('Could not sign out completely.')
    }
  }

  const name = user ? `${user.user_first_name} ${user.user_last_name}`.trim() : ''

  return (
    <div ref={rootRef} className='relative'>
      <button
        ref={buttonRef}
        type='button'
        aria-haspopup='menu'
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
        className='flex items-center gap-2 h-11 pl-1 pr-2 sm:pr-3 rounded-full border border-white/20 bg-white/[0.04] hover:bg-white/[0.1] cursor-pointer transition-colors motion-reduce:transition-none'
      >
        {user?.user_image ? (
          <img src={user.user_image} alt='' className='w-9 h-9 rounded-full object-cover' />
        ) : (
          <span aria-hidden='true' className='w-9 h-9 rounded-full flex items-center justify-center bg-primary-blue_accent/30 text-white font-montserrat text-[13px] font-bold'>
            {user ? initials(user) : ''}
          </span>
        )}
        <span className='hidden sm:inline-block max-w-[160px] truncate font-montserrat text-sm font-semibold text-white'>
          {name || 'Account'}
        </span>
        <span className='sr-only sm:hidden'>Account menu</span>
        <BiChevronDown aria-hidden='true' className={`w-4 h-4 text-white/60 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role='menu'
          aria-label='Account'
          onKeyDown={onMenuKey}
          className='absolute right-0 mt-2 w-[240px] overflow-hidden rounded-[16px] border border-white/15 bg-[#151517] shadow-2xl z-50 py-1'
        >
          {user && (
            <div className='px-4 py-3 border-b border-white/10'>
              <p className='font-montserrat text-sm font-semibold text-white truncate'>{name}</p>
              <p className='font-inter text-[12px] text-white/50 truncate'>
                {user.user_username ? `@${user.user_username}` : user.user_email || user.user_phone}
              </p>
            </div>
          )}
          {ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              role='menuitem'
              tabIndex={-1}
              aria-current={pathname === to ? 'page' : undefined}
              onClick={() => setOpen(false)}
              className={`${item} ${pathname === to ? 'text-white font-semibold' : 'text-white/85'}`}
            >
              <Icon aria-hidden='true' className='w-[18px] h-[18px] text-white/60' />
              {label}
            </Link>
          ))}
          <div role='separator' className='my-1 border-t border-white/10' />
          <button type='button' role='menuitem' tabIndex={-1} onClick={signOut} className={`${item} text-[#ff9b9b]`}>
            <BiLogOut aria-hidden='true' className='w-[18px] h-[18px]' />
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
