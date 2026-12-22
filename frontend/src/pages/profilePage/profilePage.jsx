import { useEffect, useState } from 'react'
import { BiCheckCircle, BiLockAlt } from 'react-icons/bi'
import { api, auth, errorMessage } from '../../services/api'
import { notify } from '../../services/notifications'
import MeetingHistory from '../../components/meetings/MeetingHistory'
import Navbar from '../../components/navbar/Navbar'
import { CAPTION_LANGUAGES, initials, profileChanges } from '../../lib/profile'

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

const section = 'mt-6 rounded-[20px] border border-white/10 bg-white/[0.02] p-5 sm:p-6'
const label = 'font-inter text-[12px] text-white/55'
const input = 'w-full h-11 rounded-[12px] border border-white/20 bg-transparent px-3.5 text-white font-inter text-sm outline-none focus:border-primary-blue_accent transition-colors motion-reduce:transition-none aria-[invalid=true]:border-red-400'
const button = 'h-10 px-4 rounded-full border border-white/20 text-white/85 font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed'

function Info({ name, children }) {
  return (
    <div className='flex flex-col gap-0.5 min-w-0'>
      <dt className={label}>{name}</dt>
      <dd className='font-inter text-sm text-white break-words'>{children}</dd>
    </div>
  )
}

function AccountForm({ user, onSaved }) {
  const [form, setForm] = useState({ first: user.user_first_name, last: user.user_last_name, language: user.user_language || 'en' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changes = profileChanges(user, form)
  const invalid = { first: !form.first.trim(), last: !form.last.trim() }
  const canSave = Object.keys(changes).length > 0 && !invalid.first && !invalid.last && !busy

  const edit = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }))
    setError('')
  }

  const save = async (event) => {
    event.preventDefault()
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      const next = await api.updateMe(changes)
      onSaved(next)
      setForm({ first: next.user_first_name, last: next.user_last_name, language: next.user_language || 'en' })
      notify.success('Your profile is saved.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} noValidate className='mt-5 grid gap-4 sm:grid-cols-2'>
      <label className='flex flex-col gap-1.5'>
        <span className={label}>First name</span>
        <input className={input} value={form.first} onChange={edit('first')} maxLength={64} autoComplete='given-name' aria-invalid={invalid.first} />
      </label>
      <label className='flex flex-col gap-1.5'>
        <span className={label}>Last name</span>
        <input className={input} value={form.last} onChange={edit('last')} maxLength={64} autoComplete='family-name' aria-invalid={invalid.last} />
      </label>
      <label className='flex flex-col gap-1.5 sm:col-span-2'>
        <span className={label}>Caption language</span>
        <select className={`${input} cursor-pointer [&>option]:bg-primary-black`} value={form.language} onChange={edit('language')}>
          {CAPTION_LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>{language.label}</option>
          ))}
        </select>
        <span className='font-inter text-[12px] text-white/45'>
          Captions start in this language when you join a meeting. You can still change it during the meeting.
        </span>
      </label>
      <div className='sm:col-span-2 flex items-center gap-3'>
        <button type='submit' disabled={!canSave} className='h-10 px-5 rounded-full bg-primary-blue_accent hover:bg-primary-blue_accent/80 text-white font-montserrat text-[12px] font-semibold cursor-pointer disabled:bg-white/10 disabled:text-white/40 disabled:cursor-not-allowed'>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        {(invalid.first || invalid.last) && <span className='font-inter text-[12px] text-red-400'>Enter your first and last name.</span>}
        {error && <span role='alert' className='font-inter text-[12px] text-red-400'>{error}</span>}
      </div>
    </form>
  )
}

function PasswordSection({ user }) {
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)

  if (!user.user_email)
    return <p className='mt-3 font-inter text-[13px] text-white/55'>You sign in with a code sent to your phone, so there is no password to change.</p>

  const send = async () => {
    setBusy(true)
    try {
      await auth.forgotPassword(user.user_email)
      setSent(true)
      notify.info('Check your email for the reset link.')
    } catch (err) {
      notify.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='mt-3 flex flex-wrap items-center gap-3'>
      <p className='flex-1 min-w-[220px] font-inter text-[13px] text-white/55'>
        {sent ? `A reset link is on its way to ${user.user_email}. It works for 30 minutes.` : `We email a link to ${user.user_email} to choose a new password.`}
      </p>
      <button type='button' onClick={send} disabled={busy || sent} className={button}>
        {busy ? 'Sending…' : sent ? 'Link sent' : 'Send reset link'}
      </button>
    </div>
  )
}

// Your account and the meetings you joined. Only you see this page: there is no way to open
// someone else's. The history holds facts only (date, title, role, recap status, your own agenda),
// never speaking time, an engagement score or sentiment (MAWIID-AI-BOOK §3, §13, §19).
export default function ProfilePage() {
  const [user, setUser] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [loadingMeetings, setLoadingMeetings] = useState(true)

  useEffect(() => {
    let live = true
    api.getMe()
      .then((me) => live && setUser(me))
      .catch((err) => live && setError(errorMessage(err)))
    return () => {
      live = false
    }
  }, [])

  return (
    <div className='min-h-screen min-h-[100dvh] w-full bg-primary-black overflow-x-hidden'>
      <Navbar />
      <main className='mx-auto w-full max-w-[760px] px-4 pt-4 pb-8 sm:pt-6 sm:pb-12'>
        <div className='flex items-center gap-3'>
          <h1 className='flex-1 font-montserrat text-2xl sm:text-3xl font-bold text-white'>Profile</h1>
        </div>
        <p className='mt-2 flex items-center gap-1.5 font-inter text-[13px] text-white/50'>
          <BiLockAlt className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
          Only you can see this page.
        </p>

        {error && <p role='alert' className='mt-6 font-inter text-sm text-red-400'>{error}</p>}
        {!user && !error && <p aria-live='polite' className='mt-6 font-inter text-sm text-white/50'>Loading…</p>}

        {user && (
          <>
            <section className={section} aria-labelledby='profile-account'>
              <div className='flex items-center gap-4'>
                {user.user_image ? (
                  <img src={user.user_image} alt='' className='w-14 h-14 rounded-full object-cover shrink-0' />
                ) : (
                  <span aria-hidden='true' className='w-14 h-14 rounded-full shrink-0 flex items-center justify-center bg-primary-blue_accent/25 text-white font-montserrat text-lg font-bold'>
                    {initials(user)}
                  </span>
                )}
                <div className='min-w-0'>
                  <h2 id='profile-account' className='font-montserrat text-lg font-semibold text-white truncate'>
                    {user.user_first_name} {user.user_last_name}
                  </h2>
                  {user.user_username && <p className='font-inter text-[13px] text-white/55'>@{user.user_username}</p>}
                </div>
              </div>

              <dl className='mt-5 grid gap-4 sm:grid-cols-3'>
                {user.user_email && (
                  <Info name='Email'>
                    {user.user_email}
                    {user.user_email_verified_at && (
                      <span className='ml-1.5 inline-flex items-center gap-0.5 text-[12px] text-[#9fb0ff]'>
                        <BiCheckCircle className='w-3.5 h-3.5' aria-hidden='true' />verified
                      </span>
                    )}
                  </Info>
                )}
                {user.user_phone && <Info name='Phone'>{user.user_phone}</Info>}
                <Info name='Member since'>{DAY.format(new Date(user.created_at))}</Info>
              </dl>
              <p className='mt-3 font-inter text-[12px] text-white/40'>Your username, email and phone are how you sign in, so they can't be changed here.</p>

              <AccountForm user={user} onSaved={setUser} />
            </section>

            <section className={section} aria-labelledby='profile-password'>
              <h2 id='profile-password' className='font-montserrat text-base font-semibold text-white'>Password</h2>
              <PasswordSection user={user} />
            </section>
          </>
        )}

        <section className='mt-10' aria-labelledby='profile-meetings'>
          <div className='flex items-center gap-3'>
            <h2 id='profile-meetings' className='flex-1 font-montserrat text-xl font-bold text-white'>Meeting history</h2>
            <button type='button' onClick={() => setReloadKey((key) => key + 1)} disabled={loadingMeetings} className={`${button} disabled:cursor-wait`}>
              Refresh
            </button>
          </div>
          <p className='mt-2 font-inter text-[13px] text-white/50'>
            Meetings you joined, newest first. Each one is deleted 90 days after it ends.
          </p>
          <MeetingHistory reloadKey={reloadKey} onLoading={setLoadingMeetings} />
        </section>
      </main>
    </div>
  )
}
