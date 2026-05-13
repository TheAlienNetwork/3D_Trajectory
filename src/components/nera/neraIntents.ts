/** Pull numeric literals from speech (MD, inc, azi, station index). */
export function extractNumbers(text: string): number[] {
  const m = text.match(/-?\d+(?:\.\d+)?/g)
  if (!m) return []
  return m.map((x) => Number(x)).filter((n) => Number.isFinite(n))
}

const ORDINAL_WORD: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
  twentieth: 20,
}

const DIGIT_WORD: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}

export function parseStationIndexFromSpeech(text: string, maxStation: number): number | null {
  const t = text.toLowerCase()
  const mNum = t.match(/(?:station|stn|step)\s*(?:number|#|no\.?)?\s*(\d+)/i)
  if (mNum) {
    const n = Number(mNum[1])
    if (Number.isFinite(n) && n >= 1) return Math.min(n, maxStation) - 1
  }
  const mGo = t.match(/(?:go to|jump to|travel to|analyze|analyse)\s+(?:station\s+)?(\d+)/i)
  if (mGo) {
    const n = Number(mGo[1])
    if (Number.isFinite(n) && n >= 1) return Math.min(n, maxStation) - 1
  }
  const mHash = t.match(/#\s*(\d+)/)
  if (mHash) {
    const n = Number(mHash[1])
    if (Number.isFinite(n) && n >= 1) return Math.min(n, maxStation) - 1
  }
  for (const [w, idx] of Object.entries(ORDINAL_WORD)) {
    if (new RegExp(`\\b${w}\\s+(?:survey\\s+)?station\\b`).test(t) || new RegExp(`\\b${w}\\b`).test(t)) {
      if (t.includes('station') || t.includes('survey') || t.includes('stop')) {
        return Math.min(idx, maxStation) - 1
      }
    }
  }
  const nums = extractNumbers(text)
  if (nums.length === 1 && nums[0]! >= 1 && nums[0]! <= maxStation && /station|survey|stop|marker|orb/i.test(t)) {
    return Math.floor(nums[0]!) - 1
  }
  for (const [w, d] of Object.entries(DIGIT_WORD)) {
    if (new RegExp(`\\b${w}\\b`).test(t) && /station|survey|stop/i.test(t)) {
      if (d >= 1 && d <= maxStation) return d - 1
    }
  }
  return null
}

export function stripWakeWord(text: string): string {
  return text.replace(/^\s*nera\s*[,.:]?\s*/i, '').trim()
}

export type AddDialogue =
  | { kind: 'idle' }
  | { kind: 'add_main'; step: 'md' | 'inc' | 'azi'; partial: { md?: number; inc?: number; azi?: number } }
  | { kind: 'add_offset'; step: 'md' | 'inc' | 'azi'; partial: { md?: number; inc?: number; azi?: number } }

export function detectAddIntent(t: string): 'main' | 'offset' | null {
  if (!/(add|create|insert|new)\s+(a\s+)?(survey\s+)?station/i.test(t)) return null
  if (/\boffset\b|\btwin\b|\bother\s+well\b/i.test(t)) return 'offset'
  return 'main'
}

export function wantsAnalyze(t: string): boolean {
  return /(analyze|analyse|inspect|zoom\s+in|open\s+ar|hologram|blueprint)/i.test(t)
}

export function wantsGoToOrAnalyze(t: string): boolean {
  if (wantsAnalyze(t)) return true
  if (/(go\s+to|jump\s+to|travel\s+to|show\s+me|fly\s+to|focus|select)\s+/i.test(t)) return true
  if (/\bopen\s+(the\s+)?(station|survey|inspect)/i.test(t)) return true
  return false
}

export function wantsClosestWell(t: string): boolean {
  return /(closest|nearest)\s+(well|hole|offset|bore)/i.test(t) || /how\s+close/i.test(t)
}

export function wantsWellCount(t: string): boolean {
  return /how\s+many\s+wells/i.test(t) || /number\s+of\s+wells/i.test(t)
}

export function wantsActiveWell(t: string): boolean {
  return (
    /(what|which)\s+well(\s+are|\s+is|\s+we)/i.test(t) ||
    /(current|active)\s+well/i.test(t) ||
    /what\s+bore/i.test(t)
  )
}

export function wantsCancel(t: string): boolean {
  return /^(cancel|never\s*mind|stop|forget\s*it|abort)\b/i.test(t.trim())
}
