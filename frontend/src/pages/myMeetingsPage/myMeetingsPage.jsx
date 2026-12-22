import { useState } from 'react'
import Navbar from '../../components/navbar/Navbar'
import MeetingHistory from '../../components/meetings/MeetingHistory'

// The meetings you joined, newest first, with their recap. The profile page shows the same list.
export default function MyMeetingsPage() {
  const [reloadKey, setReloadKey] = useState(0)
  const [loading, setLoading] = useState(true)

  return (
    <div className='min-h-screen min-h-[100dvh] w-full bg-primary-black overflow-x-hidden'>
      <Navbar />
      <main className='mx-auto w-full max-w-[760px] px-4 pt-4 pb-8 sm:pt-6 sm:pb-12'>
        <div className='flex items-center gap-3'>
          <h1 className='flex-1 font-montserrat text-2xl sm:text-3xl font-bold text-white'>My meetings</h1>
          <button
            type='button'
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
            className='h-10 px-4 rounded-full border border-white/20 text-white/85 font-montserrat text-[12px] font-semibold cursor-pointer hover:bg-white/[0.08] disabled:opacity-50 disabled:cursor-wait'
          >
            Refresh
          </button>
        </div>
        <p className='mt-2 font-inter text-[13px] text-white/50'>
          Meetings you joined, newest first. A recap appears once everyone has left and the host has confirmed it.
        </p>

        <MeetingHistory reloadKey={reloadKey} onLoading={setLoading} />
      </main>
    </div>
  )
}
