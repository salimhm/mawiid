// Microphones, cameras and speakers, as the browser lists them.
export const DEVICE_KINDS = ['audioinput', 'videoinput', 'audiooutput']

export function groupDevices(list = []) {
  // Before the browser is allowed to use the microphone or camera, it lists devices with no id
  // and no name: there is nothing to pick from yet.
  const usable = list.filter((device) => device.deviceId)
  return Object.fromEntries(DEVICE_KINDS.map((kind) => [kind, usable.filter((device) => device.kind === kind)]))
}

// Which device of the list is in use. With none picked it is the browser's default: Chrome
// lists it as 'default', others put it first.
export function currentDevice(devices = [], activeId = '') {
  const found = devices.find((device) => device.deviceId === activeId)
    || devices.find((device) => device.deviceId === 'default')
    || devices[0]
  return found?.deviceId || ''
}

export const canPickSpeaker = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype
