import { useCallback, useEffect, useState } from 'react'
import { groupDevices } from '../lib/devices'

// The microphones, cameras and speakers of this computer, kept up to date when one is plugged
// in or out. `refresh` reads them again: their names appear once the browser may use them.
export function useDeviceList() {
  const [devices, setDevices] = useState(() => groupDevices())

  const refresh = useCallback(async () => {
    try {
      setDevices(groupDevices(await navigator.mediaDevices.enumerateDevices()))
    } catch {
      // Not available here (an insecure page): the menus say there is nothing to pick.
    }
  }, [])

  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.addEventListener)
      return
    media.addEventListener('devicechange', refresh)
    return () => media.removeEventListener('devicechange', refresh)
  }, [refresh])

  return { devices, refresh }
}
