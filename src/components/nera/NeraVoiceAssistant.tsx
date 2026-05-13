import { useCallback, useEffect, useRef, useState } from 'react'
import { useTrajectoryStore } from '../../state/trajectoryStore'
import type { SurveyStation } from '../../domain/surveyTypes'
import {
  detectAddIntent,
  extractNumbers,
  parseStationIndexFromSpeech,
  stripWakeWord,
  wantsActiveWell,
  wantsAnalyze,
  wantsCancel,
  wantsClosestWell,
  wantsGoToOrAnalyze,
  wantsWellCount,
  type AddDialogue,
} from './neraIntents'
import { getClosestOffsetOrPadToMain } from './neraPadDistance'
import { cancelNeraSpeech, metersToFeet, pickFemaleVoice, speakAsNera } from './neraSpeech'

/** Web Speech API (Chrome / Edge); not in all TS DOM typings. */
interface NeraSpeechRecognition extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  onresult: ((this: NeraSpeechRecognition, ev: SpeechRecognitionEvent) => void) | null
  onerror: ((this: NeraSpeechRecognition, ev: SpeechRecognitionErrorEvent) => void) | null
  onend: ((this: NeraSpeechRecognition, ev: Event) => void) | null
}

function getRecognitionCtor(): (new () => NeraSpeechRecognition) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: new () => NeraSpeechRecognition
    webkitSpeechRecognition?: new () => NeraSpeechRecognition
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
}

function sortSurveyRows(rows: SurveyStation[]): SurveyStation[] {
  return [...rows].sort((a, b) => a.md - b.md)
}

export function NeraVoiceAssistant() {
  const mainSurvey = useTrajectoryStore((s) => s.mainSurvey)
  const offsetSurvey = useTrajectoryStore((s) => s.offsetSurvey)
  const mainTrajectory = useTrajectoryStore((s) => s.mainTrajectory)
  const offsetTrajectory = useTrajectoryStore((s) => s.offsetTrajectory)
  const extraPadTrajectories = useTrajectoryStore((s) => s.extraPadTrajectories)
  const mainWellName = useTrajectoryStore((s) => s.mainWellName)
  const offsetWellName = useTrajectoryStore((s) => s.offsetWellName)
  const cameraFollowWell = useTrajectoryStore((s) => s.cameraFollowWell)
  const focusedStationIndex = useTrajectoryStore((s) => s.focusedStationIndex)

  const setMainSurvey = useTrajectoryStore((s) => s.setMainSurvey)
  const setOffsetSurvey = useTrajectoryStore((s) => s.setOffsetSurvey)
  const goToSurveyStation = useTrajectoryStore((s) => s.goToSurveyStation)
  const forceOpenStationArInspect = useTrajectoryStore((s) => s.forceOpenStationArInspect)
  const openOffsetGlassPortal = useTrajectoryStore((s) => s.openOffsetGlassPortal)
  const focusNextStation = useTrajectoryStore((s) => s.focusNextStation)
  const focusPrevStation = useTrajectoryStore((s) => s.focusPrevStation)
  const focusFirstStation = useTrajectoryStore((s) => s.focusFirstStation)
  const focusLastStation = useTrajectoryStore((s) => s.focusLastStation)
  const closeStationArInspect = useTrajectoryStore((s) => s.closeStationArInspect)
  const dismissOffsetWellInspect = useTrajectoryStore((s) => s.dismissOffsetWellInspect)
  const toggleDarkMode = useTrajectoryStore((s) => s.toggleDarkMode)
  const toggleVizCinematicFx = useTrajectoryStore((s) => s.toggleVizCinematicFx)

  const [panelOpen, setPanelOpen] = useState(false)
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [neraLine, setNeraLine] = useState('Tap the mic and say “Nera” followed by a command.')
  const [speechOk, setSpeechOk] = useState(true)

  const dialogueRef = useRef<AddDialogue>({ kind: 'idle' })
  const recRef = useRef<NeraSpeechRecognition | null>(null)
  const listeningRef = useRef(false)

  useEffect(() => {
    const load = () => pickFemaleVoice()
    load()
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = load
    return () => {
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = null
    }
  }, [])

  useEffect(() => {
    listeningRef.current = listening
  }, [listening])

  const speak = useCallback((text: string, then?: () => void) => {
    setNeraLine(text)
    speakAsNera(text, then)
  }, [])

  const stopRec = useCallback(() => {
    try {
      recRef.current?.stop()
    } catch {
      /* already stopped */
    }
    recRef.current = null
    setListening(false)
  }, [])

  const finishAddMain = useCallback(
    (md: number, inc: number, azi: number) => {
      const rows = sortSurveyRows([...mainSurvey, { md, inc, azi }])
      setMainSurvey(rows)
      const idx = rows.findIndex((r) => r.md === md && r.inc === inc && r.azi === azi)
      useTrajectoryStore.getState().goToSurveyStation('main', Math.max(0, idx))
      dialogueRef.current = { kind: 'idle' }
      speak(`Added main survey station at ${md} meters measured depth. You are now focused on that station.`)
    },
    [mainSurvey, setMainSurvey, speak],
  )

  const finishAddOffset = useCallback(
    (md: number, inc: number, azi: number) => {
      const rows = sortSurveyRows([...offsetSurvey, { md, inc, azi }])
      setOffsetSurvey(rows)
      const idx = rows.findIndex((r) => r.md === md && r.inc === inc && r.azi === azi)
      useTrajectoryStore.getState().goToSurveyStation('offset', Math.max(0, idx))
      dialogueRef.current = { kind: 'idle' }
      speak(`Added offset survey station at ${md} meters MD. Focus is on the offset well at that station.`)
    },
    [offsetSurvey, setOffsetSurvey, speak],
  )

  const processUserText = useCallback(
    (raw: string) => {
      const text = stripWakeWord(raw).trim()
      if (!text) return
      setTranscript(text)

      const t = text.toLowerCase()
      if (wantsCancel(t)) {
        dialogueRef.current = { kind: 'idle' }
        cancelNeraSpeech()
        speak('Cancelled.')
        return
      }

      const d = dialogueRef.current
      if (d.kind === 'add_main' || d.kind === 'add_offset') {
        const nums = extractNumbers(text)
        if (nums.length >= 3) {
          const [md, inc, azi] = nums as [number, number, number]
          if (d.kind === 'add_main') finishAddMain(md, inc, azi)
          else finishAddOffset(md, inc, azi)
          return
        }
        if (nums.length === 0) {
          speak(`I need a number for ${d.step === 'md' ? 'measured depth' : d.step === 'inc' ? 'inclination' : 'azimuth'}.`)
          return
        }
        const v = nums[0]!
        const next = { ...d.partial }
        if (d.step === 'md') {
          next.md = v
          dialogueRef.current = { kind: d.kind, step: 'inc', partial: next }
          speak('What is the inclination in degrees?')
          return
        }
        if (d.step === 'inc') {
          next.inc = v
          dialogueRef.current = { kind: d.kind, step: 'azi', partial: next }
          speak('What is the azimuth in degrees?')
          return
        }
        next.azi = v
        const md = next.md ?? 0
        const inc = next.inc ?? 0
        const azi = next.azi ?? 0
        if (d.kind === 'add_main') finishAddMain(md, inc, azi)
        else finishAddOffset(md, inc, azi)
        return
      }

      const add = detectAddIntent(t)
      if (add) {
        dialogueRef.current =
          add === 'main' ? { kind: 'add_main', step: 'md', partial: {} } : { kind: 'add_offset', step: 'md', partial: {} }
        speak(
          add === 'main'
            ? 'Adding a main bore survey station. What is the measured depth in meters? You can also say all three numbers: depth, inclination, azimuth.'
            : 'Adding an offset survey station. What is the measured depth in meters? Or say depth, inclination, and azimuth together.',
        )
        return
      }

      const activeTr = cameraFollowWell === 'offset' ? offsetTrajectory : mainTrajectory
      const maxSt = activeTr?.points.length ?? 0
      if (maxSt === 0) {
        speak('There is no trajectory loaded yet. Add survey rows in the data panel first.')
        return
      }

      if (wantsClosestWell(t)) {
        const c = getClosestOffsetOrPadToMain(mainTrajectory, offsetTrajectory, offsetWellName, extraPadTrajectories)
        if (!c) {
          speak('There is no offset or pad offset trajectory to compare. Add offset survey stations first.')
          return
        }
        const ft = metersToFeet(c.distanceM)
        speak(
          `The closest other well path to the main bore is ${c.name}. Minimum center-to-center distance in three D is ${c.distanceM.toFixed(
            1,
          )} meters, about ${ft.toFixed(0)} feet.`,
        )
        return
      }

      if (wantsWellCount(t)) {
        let n = 1
        if (offsetSurvey.length >= 2) n += 1
        n += extraPadTrajectories.filter((b) => b.trajectory && b.trajectory.points.length > 1).length
        speak(
          `This scene has ${n} modeled well paths: the main bore${offsetSurvey.length >= 2 ? ', the primary offset' : ''}${
            extraPadTrajectories.length ? ', and pad offset slots with trajectories' : ''
          }.`,
        )
        return
      }

      if (wantsActiveWell(t)) {
        const name = cameraFollowWell === 'offset' ? offsetWellName : mainWellName
        speak(
          `We are following the ${cameraFollowWell} well, ${name}. Survey station index ${focusedStationIndex + 1} of ${maxSt}.`,
        )
        return
      }

      if (/(next|following)\s+station/i.test(t)) {
        focusNextStation()
        speak('Next station.')
        return
      }
      if (/(previous|prior|back)\s+station/i.test(t)) {
        focusPrevStation()
        speak('Previous station.')
        return
      }
      if (/\bfirst\s+station\b/i.test(t)) {
        focusFirstStation()
        speak('First station.')
        return
      }
      if (/\blast\s+station\b/i.test(t)) {
        focusLastStation()
        speak('Last station.')
        return
      }

      if (/close\s+(inspect|ar|hologram|overlay)|exit\s+inspect|dismiss/i.test(t)) {
        closeStationArInspect()
        dismissOffsetWellInspect()
        speak('Closed inspect views.')
        return
      }

      if (/toggle\s+dark|dark\s+mode/i.test(t)) {
        toggleDarkMode()
        speak('Toggled theme.')
        return
      }
      if (/cinematic|bloom|post\s*fx/i.test(t)) {
        toggleVizCinematicFx()
        speak('Toggled cinematic post effects.')
        return
      }

      const wantAnalyze = wantsAnalyze(t)
      const wantMotion = wantsGoToOrAnalyze(t)
      if (wantMotion) {
        const mainMax = mainTrajectory?.points.length ?? 0
        const offMax = offsetTrajectory?.points.length ?? 0
        const onOffset = /\boffset\b/i.test(t) && offMax > 0
        const well: 'main' | 'offset' = onOffset ? 'offset' : 'main'
        const max = well === 'offset' ? offMax : mainMax
        const idx = parseStationIndexFromSpeech(text, max)
        if (idx == null) {
          speak(`Say which station number to use, between 1 and ${max}. For example: Nera, go to station 4.`)
          return
        }
        if (wantAnalyze) {
          if (well === 'main') {
            forceOpenStationArInspect(idx)
            speak(`Analyzing main bore station ${idx + 1}. Opening inspect view.`)
          } else {
            openOffsetGlassPortal(idx)
            speak(`Analyzing offset station ${idx + 1}. Opening the downhole view.`)
          }
        } else {
          goToSurveyStation(well, idx)
          speak(`Traveling to ${well} well survey station ${idx + 1}.`)
        }
        return
      }

      speak(
        'Try: Nera, add a survey station. Nera, go to station 5. Nera, analyze station 3. Nera, what is the closest well? Nera, how many wells?',
      )
    },
    [
      cameraFollowWell,
      closeStationArInspect,
      dismissOffsetWellInspect,
      extraPadTrajectories,
      finishAddMain,
      finishAddOffset,
      focusFirstStation,
      focusLastStation,
      focusNextStation,
      focusPrevStation,
      focusedStationIndex,
      forceOpenStationArInspect,
      goToSurveyStation,
      mainTrajectory,
      mainWellName,
      offsetTrajectory,
      offsetSurvey.length,
      offsetWellName,
      openOffsetGlassPortal,
      speak,
      toggleDarkMode,
      toggleVizCinematicFx,
    ],
  )

  const startRec = useCallback(() => {
    const Ctor = getRecognitionCtor()
    if (!Ctor) {
      setSpeechOk(false)
      speak('Speech recognition is not supported in this browser. Try Chrome or Edge.')
      return
    }
    setSpeechOk(true)
    cancelNeraSpeech()
    const rec = new Ctor()
    rec.lang = 'en-US'
    rec.continuous = true
    rec.interimResults = false
    rec.maxAlternatives = 1

    rec.onresult = (ev: SpeechRecognitionEvent) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (!ev.results[i].isFinal) continue
        const phrase = ev.results[i][0].transcript
        if (phrase) processUserText(phrase)
      }
    }

    rec.onerror = (ev: SpeechRecognitionErrorEvent) => {
      if (ev.error === 'not-allowed') {
        setSpeechOk(false)
        speak('Microphone permission was denied.')
        stopRec()
      }
    }

    rec.onend = () => {
      if (listeningRef.current) {
        window.setTimeout(() => {
          try {
            if (listeningRef.current && recRef.current) recRef.current.start()
          } catch {
            /* ignore */
          }
        }, 180)
      }
    }

    recRef.current = rec
    try {
      rec.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [processUserText, speak, stopRec])

  useEffect(() => () => stopRec(), [stopRec])

  return (
    <div className="nera-root">
      <button
        type="button"
        className={`nera-fab ${listening ? 'nera-fab--live' : ''}`}
        title={panelOpen ? 'Collapse Nera' : 'Open Nera — voice assistant'}
        onClick={() => setPanelOpen((o) => !o)}
      >
        <span className="nera-fab-ring" aria-hidden />
        <span className="nera-fab-label">Nera</span>
      </button>

      {panelOpen && (
        <div className="nera-panel" role="dialog" aria-label="Nera voice assistant">
          <header className="nera-panel-head">
            <h3>Nera</h3>
            <span className="nera-panel-sub">Voice · trajectory copilot</span>
          </header>
          <p className="nera-panel-line">{neraLine}</p>
          <div className="nera-transcript" aria-live="polite">
            {transcript ? `You: ${transcript}` : '—'}
          </div>
          <div className="nera-actions">
            <button
              type="button"
              className={listening ? 'nera-mic nera-mic--on' : 'nera-mic'}
              onClick={() => {
                if (listening) {
                  stopRec()
                  cancelNeraSpeech()
                  speak('Listening paused.')
                } else {
                  setNeraLine('Listening — say “Nera” and your command.')
                  startRec()
                }
              }}
            >
              {listening ? 'Stop mic' : 'Start mic'}
            </button>
          </div>
          {!speechOk && <p className="nera-warn">Use HTTPS and allow the microphone for voice commands.</p>}
          <ul className="nera-hints">
            <li>“Nera, add a survey station” — then answer MD, inc, azimuth</li>
            <li>“Nera, go to station 4” / “Nera, analyze station 4”</li>
            <li>“Nera, what is the closest well?” · “Nera, how many wells?”</li>
          </ul>
        </div>
      )}
    </div>
  )
}
