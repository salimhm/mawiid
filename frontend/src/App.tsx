import { Routes, Route } from 'react-router-dom'
import WelcomingPage from './pages/welcomingPage/welcomingPage'
import Landing_Page from './pages/landingPage/landingPage'
import MeetRoomPage from './pages/meetRoomPage/meetRoomPage'
import MeetEndedPage from './pages/meetEndedPage/meetEndedPage'
import MyMeetingsPage from './pages/myMeetingsPage/myMeetingsPage'
import ProfilePage from './pages/profilePage/profilePage'
import VerifyEmailPage from './pages/authPage/verify-email'
import ResetPasswordPage from './pages/authPage/reset-password'
import RequireAuth from './components/requireAuth'

export function App() {
  return (
    <Routes>
      <Route path='/' element={<Landing_Page />} />
      <Route path='/auth/verify-email' element={<VerifyEmailPage />} />
      <Route path='/auth/reset-password' element={<ResetPasswordPage />} />
      <Route path='/welcome' element={<RequireAuth><WelcomingPage /></RequireAuth>} />
      <Route path='/meet/:roomCode' element={<RequireAuth><MeetRoomPage /></RequireAuth>} />
      <Route path='/meetings' element={<RequireAuth><MyMeetingsPage /></RequireAuth>} />
      <Route path='/profile' element={<RequireAuth><ProfilePage /></RequireAuth>} />
      <Route path='/meet-ended' element={<RequireAuth><MeetEndedPage /></RequireAuth>} />
    </Routes>
  )
}

export default App
