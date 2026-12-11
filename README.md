# Chimera Voice Lab

> An independent, unofficial project. It is not made by or affiliated with the authors of
> [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) or
> [chimera-kit](https://github.com/gwendall/chimera-kit); it uses their published, MIT-licensed work.

A web lab that runs the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) **physical-modeling voice synthesis engine** in the browser to read typed sentences aloud. It uses no external TTS API and no browser `SpeechSynthesis`: all audio is computed by simulating airflow through vocal folds and a vocal tract in WebAssembly.

```
npm install
npm run dev            # http://localhost:5173
npm run build          # type check + production build (dist/)
npm run preview        # serve the build locally
npm run verify:engine  # load the real WASM engine in Node and check each setting's effect
```

> **Input languages: English, 한국어, IPA.** English is read by chimera-kit's own planner. Korean and
> IPA are read by this lab's front ends and rendered by the same engine as a timed score:
> - **Korean:** pronunciation rules ported from the original CHIMERA's Korean front end; Seoul
>   intonation; three stop series built from sounds the engine has.
> - **IPA:** any of the engine's 92 sounds.
>
> Sounds this engine build lacks (ɕ tɕ dʑ) are replaced by the nearest one in Korean and marked ⚠;
> in IPA they are refused. No other TTS is used. Details, measurements and limits:
> **[docs/KOREAN.md](docs/KOREAN.md)** (Korean).

> **Pitch graph and singing.** Above the phoneme timeline, the pitch the voice was given is drawn
> on a semitone scale with a handle per syllable: drag one up or down and the new version renders
> and plays from that word. A grip at each syllable's end changes its length, and one under each
> word adds a pause after it. **Sing** mode sings lyrics on a melody you write (`C4 D4:0.5 E4:2`),
> one note per syllable, with rests (`r:1`), in English (chimera-kit's own song planner), Korean or IPA (this lab's
> song builder on the same front ends); there the handles are the notes, their lengths (in beats) and the rests between them. Both are measured in the
> audio (`npm run verify:pitch-song`). Details and limits: **[docs/PITCH_AND_SINGING.md](docs/PITCH_AND_SINGING.md)** (Korean).

---

## Real-time vocal tract visualization

The centre of the page shows a midsagittal section of the head and neck, animated from the
CHIMERA engine's own vocal-tract state and synced to the audio (Speech Mode), or driven live by
sliders and draggable handles (Manual Mode). How it works, what is engine data and what is an
estimate, and how it was verified: **[docs/VOCAL_TRACT.md](docs/VOCAL_TRACT.md)** (Korean).

Checks: `npm run verify` (engine settings, geometry port vs. the engine, telemetry path, Korean
rules vs. the original's tests, Korean/IPA against the real engine, pitch edits and sung notes
measured in the audio).

## 1. Analysis of the source projects

| Item | Content |
|---|---|
| CHIMERA (jamesondh/chimera-vocal-synth) | Rust physical-modeling voice synthesizer compiled to WebAssembly. No samples and no neural networks. Simulates the lungs, a glottis (parametric glottal pulse), and a branched vocal tract (FDTD transmission-line network). **MIT**, © 2026 Jameson Hodge |
| chimera-kit (npm, 0.1.0) | JavaScript toolkit for CHIMERA. Handles WASM loading, Worker, playback, and scores (timing/pitch). **MIT** |
| CMU Pronouncing Dictionary | English pronunciation dictionary (`cmudict.txt.gz`). BSD-style license, see `THIRD_PARTY_NOTICES.md` |

Since chimerakit.dev could not be reached during development (DNS error), **the API was checked directly against the README and type definitions (`dist/*.d.ts`) bundled in the npm package.** Every API used in this project exists in those files:

- `createWorkerVoice({ worker, wasm, dictionary })` → `AsyncVoice`
- `voice.stream(text, { body, rate, delivery, intensity, chunkSize })` → `AsyncGenerator<Float32Array>`
- `BodySpec`: `female, child, size, throat, pitch, breathiness, tension, brightness, fry, roughness`
- `MOODS` (neutral, happy, excited, angry, cold, sad, tired, calm, scared, bored, whisper)
- `unlockAudio(context)` (mobile audio unlock)

## 2. Where each setting goes in the engine

| UI | chimera-kit option | Physical meaning |
|---|---|---|
| Male / Female / Child | `body: { female: 0|1, child: 0|1 }` | Blend between the three calibrated airway bodies |
| Pitch (±12 st) | `body.pitch` | Semitones up or down from the body's own speaking pitch |
| Speaking rate | `rate` | Speaking-rate multiplier |
| Emotion + intensity | `delivery`, `intensity` | Score transform: rate, pitch, pitch range, gain, breath, tension, pauses |
| Vocal fold tension | `body.tension` | 0 lax → 1 pressed |
| Breathiness | `body.breathiness` | Air leaking through the glottis |
| Vocal fry / roughness / brightness | `body.fry / roughness / brightness` | Glottal source character |
| Airway size / throat length | `body.size / throat` | Vocal tract anatomy (length and width) |

Each body's own default physical values live inside the WASM, so the UI does not invent them. A physical parameter **is sent to the engine only when its checkbox is ticked (override)**. Otherwise the body's calibrated value is used.

`npm run verify:engine` confirms the above with the real engine. Every setting changes the samples, and `body: "female"` and `{ female: 1 }` produce identical samples:

```
preset female vs {female:1}    IDENTICAL
breathiness 0.8                max sample diff 0.2166
tension 0.9                    max sample diff 1.0320
happy + tension .95            max sample diff 1.4131   ← physical values apply on top of emotion too
"안녕하세요" -> THROWS: nothing to say: the text has no pronounceable words
```

## 3. Architecture

```
src/
├─ engine/            ← pure TypeScript, no React dependency
│  ├─ chimeraEngine.ts   WASM Worker lifecycle: init / synthesize / dispose
│  ├─ audioPlayer.ts     Web Audio playback, pause, seek, AnalyserNode
│  └─ voiceOptions.ts    UI settings → chimera-kit options (the only conversion point)
├─ hooks/             ← connects engine objects to React state
│  ├─ useChimeraEngine.ts  load/free the engine, load status, Retry
│  ├─ useAudioPlayer.ts    player instance + playback state
│  ├─ useSpeech.ts         synthesize → load → play, cancel, block duplicates, cache
│  ├─ useVoiceSettings.ts  settings state and reset
│  ├─ useAnimationFrame.ts / useResizeRedraw.ts   canvas redraw loops
├─ components/        ← presentation only (no audio logic)
│  ├─ Header, Footer, TextPanel, VoiceSettingsPanel, OutputPanel
│  ├─ controls/  Slider, Segmented
│  └─ visualizers/  WaveformView, LiveScope, SpectrumView, SpectrogramView
├─ utils/             ← pure functions: wav.ts, text.ts, spectrogram.ts (FFT), format, canvas, download
├─ config/voiceControls.ts   control ranges, labels, defaults
├─ data/examples.ts          example sentences
└─ types/voice.ts            shared types
```

**Why split it this way:** the `engine/` classes don't know React, so a Vue port or a test only needs this folder. Hooks are the "translation layer" that lets React follow the lifecycle and state of those objects. Components only receive props and draw, so changing the design does not touch audio logic.

## 4. Data flow: from one click to sound

```
[TextPanel] Speak click
   │  player.unlock()        ← must run synchronously in the click (autoplay policy)
   ▼
[useSpeech.speak]
   │  checkText(): empty / too long / no English? → stop and show error
   │  renderKey(text, settings) equal to the previous one? → reuse cached audio (deterministic engine)
   │  abort the previous request + player.stop()  ← blocks duplicate playback
   ▼
[ChimeraEngine.synthesize]  ── postMessage ──►  [Web Worker: chimera-kit worker.js]
   │                                              │ text → CMUdict pronunciation → phones/timing/pitch score
   │                                              │ → WASM: airway physics simulation (48 kHz)
   │  ◄──── Float32Array chunks (4096 samples) ───┘
   │  each chunk: onProgress → "1.02 s computed"  /  cancel → break → worker stops
   ▼  concatenate chunks into one Float32Array
[AudioPlayer.load]   Float32Array → AudioBuffer
[AudioPlayer.play]   AudioBufferSourceNode → AnalyserNode → speakers
   │
   ├─► WaveformView     the whole Float32Array (min/max per pixel) + playhead
   ├─► SpectrogramView  the whole Float32Array → STFT (Hann window + FFT)
   ├─► LiveScope        AnalyserNode.getFloatTimeDomainData()   (samples playing now)
   ├─► SpectrumView     AnalyserNode.getFloatFrequencyData()    (FFT of samples playing now)
   └─► Download WAV     Float32Array → 16-bit PCM WAV (encodeWav)
```

## 5. Key technologies and why they are used

### WebAssembly (WASM)
CHIMERA computes the physics of the airway (pressure and flow through dozens of tube sections) tens of thousands of times per second. That is too heavy for plain JavaScript, so the Rust code is compiled to **WebAssembly, a binary format the browser runs at near-native speed**. The `chimera.wasm` file (700 KB, 277 KB gzipped) is the engine itself.

### Web Worker
Even WASM computing for several seconds on the main thread would freeze clicks and redraws. `createWorkerVoice` loads the WASM in a **separate thread (Worker)**, and the main thread only exchanges messages (`postMessage`). That is why the UI and the progress indicator stay responsive while a long sentence synthesizes.

### Web Audio API
- `AudioContext`: the browser's audio graph. It must be started (`resume`) from a user gesture (click or key press) → `player.unlock()` is called before the first `await` in the click handler.
- `AudioBuffer` + `AudioBufferSourceNode`: play the synthesized samples. A source node can only start once, so pause/seek stop the old node and start a new one at the offset.
- `AnalyserNode`: placed in the middle of the playback path to read **the samples actually playing** and their FFT. The visualizations use real data, not a fake animation.

### How React connects to the engine
- An engine/player is **not React state but an external object with a lifecycle**. It is created once with `useState(() => new X())` or in a `useEffect`, and freed in the cleanup (`dispose`: terminate the worker, close the AudioContext).
- In StrictMode (dev), effects run twice, so an `active` flag ignores stale load results.
- 60fps canvas redraws use `requestAnimationFrame` loops (`useAnimationFrame`) that read the player directly, without changing React state, which avoids needless re-renders.
- Audio data (`Float32Array`) is kept in state only by reference, never copied.

### Vite settings (`vite.config.ts`)
chimera-kit finds its assets with `new URL("./chimera.wasm", import.meta.url)`. Vite's dependency pre-bundling moves the file and breaks that path, so the package is excluded with `optimizeDeps.exclude`. On top of that, `chimeraEngine.ts` imports the assets with `?url` and `?worker` and passes them explicitly, so loading does not depend on how the bundler handles paths.

## 6. Exception handling

| Situation | Handling |
|---|---|
| WASM/dictionary load failure, timeout (20 s) | Shows an error message and the cause URL + **Retry** button, terminates the Worker |
| Browser without WebAssembly/Worker/AudioContext | Checked before loading, with a message |
| Empty string, no English characters | Speak disabled, reason shown (the engine would throw `nothing to say`) |
| Korean mixed into English (or Latin letters into Korean) | Warns that that part is skipped and names the mode that reads it |
| IPA with a sound the engine lacks | Error with the nearest sound it has; Speak is disabled (no silent substitution) |
| Too long (> 500 chars) | `maxlength` + counter (500 chars ≈ 30 s+ of audio) |
| Speak pressed repeatedly / during synthesis | Previous request aborted, playback stopped → always one utterance |
| Autoplay restriction | Context unlocked inside the click; if blocked anyway, a "press Play" message |
| Settings changed then download | Detects that the audio is stale (old settings) → re-renders with current settings before saving |
| Component unmount | Frees the Worker, WASM memory, AudioContext, rAF loops, ResizeObserver |

## 7. Verification performed

- `npm run verify:engine`: loads the real WASM in Node and checks each setting's effect, the input edge cases, and the WAV encoder
- `tsc --noEmit`, `vite build` pass
- Real Chrome E2E (playwright-core, run outside the project, so not a project dependency): engine load, Speak → playback, nonzero pixels on all 4 visualizers during playback, pause/resume/stop, repeated clicks, stale settings → re-rendered download + WAV header check (RIFF/WAVE, 48 kHz, 16-bit, mono), input validation, reset, no horizontal scroll on mobile (390px), WASM 404 → error → Retry recovery, cancel during synthesis → engine still usable. Same results on both the dev server and the production build.

## 8. Known limitations

- English is read by chimera-kit's planner; Korean and IPA by this lab's front ends, with the limits listed in [docs/KOREAN.md](docs/KOREAN.md) (substituted sounds, approximate tense stops, a textbook intonation model, no native-listener evaluation). Intelligibility is lower than commercial TTS, and the chimera-kit README says itself that "it is still hard to understand".
- Pitch edits and sung notes follow the engine's vocal folds, which lag a pitch change by 30–55 ms: a very short syllable (fast speech) reaches only part of a big move, as listed in [docs/PITCH_AND_SINGING.md](docs/PITCH_AND_SINGING.md).
- Rendering time is about 1/3 of the audio length (measured: 2.65 s of audio in about 0.87 s).
- The emotion magnitudes are values chimera-kit set based on studies, not validated with listeners.

## License

This project's own code: **MIT** (see `LICENSE`). Code by others included here keeps its license: the vendored CHIMERA renderer and the geometry port (MIT, © Jameson Hodge). The engine and dictionary come from the `chimera-kit` npm package and are not stored in this repository: CHIMERA (MIT, © Jameson Hodge), chimera-kit (MIT), CMU Pronouncing Dictionary (BSD-style). Details: `THIRD_PARTY_NOTICES.md`.
