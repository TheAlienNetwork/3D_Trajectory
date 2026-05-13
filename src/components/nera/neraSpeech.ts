/** Meters → feet (survey / clearance readouts). */
export function metersToFeet(m: number): number {
  return m * 3.280839895
}

const FEMALE_HINTS =
  /samantha|victoria|karen|susan|zira|hazel|female|woman|girl|jenny|aria|sara|linda|emma|ivy|joanna|joanne|michelle|sonia|heather|lisa|allison|fiona/i
const MALE_HINTS = /male|david|mark|daniel|fred|james|george|thomas|brian|steven|paul|richard|john|robert/i

export function pickFemaleVoice(): SpeechSynthesisVoice | null {
  const voices = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : []
  if (!voices.length) return null
  const en = voices.filter((v) => /^en(-|$)/i.test(v.lang))
  const pool = en.length ? en : voices
  const scored = pool.map((v) => {
    let s = 0
    if (FEMALE_HINTS.test(v.name)) s += 12
    if (MALE_HINTS.test(v.name)) s -= 25
    if (/google|microsoft|natural/i.test(v.name)) s += 2
    if (v.lang.startsWith('en-US')) s += 1
    return { v, s }
  })
  scored.sort((a, b) => b.s - a.s)
  return scored[0]?.v ?? pool[0] ?? null
}

export function cancelNeraSpeech() {
  if (typeof speechSynthesis === 'undefined') return
  speechSynthesis.cancel()
}

export function speakAsNera(text: string, onEnd?: () => void) {
  if (typeof speechSynthesis === 'undefined') return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.rate = 0.98
  u.pitch = 1.08
  u.volume = 1
  const v = pickFemaleVoice()
  if (v) u.voice = v
  u.onend = () => {
    onEnd?.()
  }
  speechSynthesis.speak(u)
}
