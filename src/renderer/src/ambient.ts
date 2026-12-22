export type Sound = 'rain' | 'brown'
let stop: (() => void) | null = null

/** Looped noise, generated here so no audio files are needed. Pass null for silence. */
export function playAmbient(sound: Sound | null): void {
  stop?.()
  stop = null
  if (!sound) return
  const ctx = new AudioContext()
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const out = buffer.getChannelData(c)
    let last = 0
    for (let i = 0; i < out.length; i++) {
      const white = Math.random() * 2 - 1
      last = (last + 0.02 * white) / 1.02
      out[i] = sound === 'brown' ? last * 3.5 : white
    }
  }
  const source = new AudioBufferSourceNode(ctx, { buffer, loop: true })
  const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: sound === 'brown' ? 900 : 2800 })
  const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: sound === 'brown' ? 10 : 400 })
  const volume = new GainNode(ctx, { gain: 0 })
  volume.gain.linearRampToValueAtTime(sound === 'brown' ? 0.4 : 0.1, ctx.currentTime + 1.5)
  source.connect(low).connect(high).connect(volume).connect(ctx.destination)
  source.start()
  stop = () => {
    volume.gain.cancelScheduledValues(ctx.currentTime)
    volume.gain.setTargetAtTime(0, ctx.currentTime, 0.15)
    setTimeout(() => void ctx.close(), 700)
  }
}
