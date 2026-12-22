import { Link } from 'react-router-dom'
import AccountButton from '../../pages/landingPage/components/accountButton'
import logo from '../../assets/logo/mawiid_logo_dark_header.png'

// The top bar of the pages outside a meeting: the logo (home) and the account menu, or Sign in.
// The landing page shows its own large logo, so it passes showLogo={false}.
// authOpen/onAuthOpenChange: control the sign-in dialog from the page (the landing page opens
// it when someone tries to create or join a meeting signed out).
export default function Navbar({ showLogo = true, authOpen, onAuthOpenChange }) {
  return (
    <header className='relative z-30 w-full'>
      <nav aria-label='Main' className='mx-auto flex w-full max-w-[1200px] items-center gap-4 px-4 sm:px-8 py-4 sm:py-5'>
        {showLogo && (
          <Link to='/' aria-label='Mawiid home' className='shrink-0 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70'>
            <img src={logo} alt='Mawiid' className='h-6 sm:h-7 w-auto' />
          </Link>
        )}
        <div className='ml-auto'>
          <AccountButton isOpen={authOpen} onOpenChange={onAuthOpenChange} />
        </div>
      </nav>
    </header>
  )
}
