import { describe, expect, test } from 'bun:test'
import { currentDevice, groupDevices } from './devices'

const mic = (deviceId) => ({ kind: 'audioinput', deviceId, label: deviceId })

describe('devices', () => {
  test('are grouped by kind, without the nameless ones listed before permission', () => {
    const groups = groupDevices([mic('a'), { kind: 'videoinput', deviceId: '', label: '' }, { kind: 'audiooutput', deviceId: 's', label: 'Speaker' }])
    expect(groups.audioinput).toHaveLength(1)
    expect(groups.videoinput).toEqual([])
    expect(groups.audiooutput).toHaveLength(1)
  })

  test('the one in use is the picked one, else the default', () => {
    expect(currentDevice([mic('default'), mic('a')], 'a')).toBe('a')
    expect(currentDevice([mic('a'), mic('default')], '')).toBe('default')
    // The picked one was unplugged.
    expect(currentDevice([mic('a'), mic('b')], 'gone')).toBe('a')
    expect(currentDevice([], 'a')).toBe('')
  })
})
