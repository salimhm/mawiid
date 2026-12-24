// The meeting's sound on this device: the audio element of every remote track, so deafen can
// silence them all, the ones that arrive later included.
//
// LiveKit unmutes every element by itself when this person's microphone starts (startAudio), so
// muting once is not enough: the volume is brought to 0 as well, and an element that gets
// unmuted while deafened is muted again.
export function createMeetingOutput({ deafened = false } = {}) {
  const elements = new Set()

  const apply = (element) => {
    element.volume = deafened ? 0 : 1
    if (element.muted !== deafened)
      element.muted = deafened
  }
  const onVolumeChange = (event) => {
    if (deafened && !event.target.muted)
      apply(event.target)
  }

  return {
    add(element) {
      elements.add(element)
      element.addEventListener('volumechange', onVolumeChange)
      apply(element)
    },
    remove(element) {
      element.removeEventListener('volumechange', onVolumeChange)
      element.remove()
      elements.delete(element)
    },
    setDeafened(next) {
      deafened = next
      elements.forEach(apply)
    },
    close() {
      elements.forEach((element) => this.remove(element))
    },
  }
}
