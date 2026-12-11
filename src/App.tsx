import { useEffect, useMemo, useState } from "react";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { OutputPanel } from "./components/OutputPanel";
import { TextPanel } from "./components/TextPanel";
import { VoiceSettingsPanel } from "./components/VoiceSettingsPanel";
import { AnatomyInspector } from "./components/tract/AnatomyInspector";
import { ArticulationControls } from "./components/tract/ArticulationControls";
import { PhonemeTimeline } from "./components/tract/PhonemeTimeline";
import { VocalTractVisualizer } from "./components/tract/VocalTractVisualizer";
import { EXAMPLES, SONG_EXAMPLES } from "./data/examples";
import type { InputLanguage } from "./lang";
import { parseMelody, setNoteBeats, setRestAfter, type SongSettings, transposeNotes } from "./lang/song";
import type { SpeechEdits } from "./engine/pitchEdit";
import type { LaneChange } from "./components/tract/PitchLane";
import { basisOf, buildRequest, type Performance } from "./engine/renderInput";
import { useAudioPlayer } from "./hooks/useAudioPlayer";
import { useChimera } from "./hooks/useChimera";
import { useChimeraEngine } from "./hooks/useChimeraEngine";
import { useSpeech } from "./hooks/useSpeech";
import { useVoiceSettings } from "./hooks/useVoiceSettings";
import type { SynthesisResult } from "./types/voice";
import { downloadFile } from "./utils/download";
import { encodeWav } from "./utils/wav";

const NO_EDITS: SpeechEdits = {};

function wavFilename(result: SynthesisResult): string {
  const { body, mood } = result.settings;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `chimera-${result.perf === "sing" ? "sung-" : ""}${body}-${mood}-${stamp}.wav`;
}

/**
 * Wires the engines, the player and the settings to the panels. Holds no audio logic itself.
 *
 *   header: name, Speech/Manual mode
 *   left:   Speech → text, transport, voice settings   |  Manual → articulation controls
 *   centre: the vocal tract
 *   right:  current sound and physical state
 *   bottom: phoneme timeline (speed, loop) and the audio output views
 */
export default function App() {
  const engine = useChimeraEngine();
  const { player, state: playback } = useAudioPlayer();
  const voice = useVoiceSettings();
  const speech = useSpeech(engine.engine, player);
  // each input language keeps its own text (and lyrics, and melody), so switching back finds it again
  const [lang, setLang] = useState<InputLanguage>("en");
  const [perf, setPerf] = useState<Performance>("speak");
  const [texts, setTexts] = useState<Record<Performance, Record<InputLanguage, string>>>({
    speak: { en: EXAMPLES.en[0].text, ko: EXAMPLES.ko[0].text, ipa: EXAMPLES.ipa[0].text },
    sing: { en: SONG_EXAMPLES.en[0].lyrics, ko: SONG_EXAMPLES.ko[0].lyrics, ipa: SONG_EXAMPLES.ipa[0].lyrics },
  });
  const [songs, setSongs] = useState<Record<InputLanguage, SongSettings>>(() => ({
    en: { melody: SONG_EXAMPLES.en[0].melody, bpm: SONG_EXAMPLES.en[0].bpm, vibrato: 30 },
    ko: { melody: SONG_EXAMPLES.ko[0].melody, bpm: SONG_EXAMPLES.ko[0].bpm, vibrato: 30 },
    ipa: { melody: SONG_EXAMPLES.ipa[0].melody, bpm: SONG_EXAMPLES.ipa[0].bpm, vibrato: 30 },
  }));
  // the pitch graph's edits belong to one text: another text (or language) starts unedited
  // edits per text (basis), so going back to a text finds its edits again
  const [edits, setEdits] = useState<Record<string, SpeechEdits>>({});
  const [englishSyllables, setEnglishSyllables] = useState<number | null>(null);
  const text = texts[perf][lang];
  const song = songs[lang];
  const basis = basisOf(perf, lang, text);
  const currentEdits = perf === "speak" ? (edits[basis] ?? NO_EDITS) : NO_EDITS;
  const [downloading, setDownloading] = useState(false);
  const lab = useChimera(player, speech.result);
  const speechMode = lab.mode === "speech";

  // English lyrics: chimera-kit's own syllable count (from its dictionary), asked of the worker
  const countLyrics = perf === "sing" && lang === "en" && engine.status === "ready" ? text.trim() : null;
  useEffect(() => {
    setEnglishSyllables(null);
    if (countLyrics === null || !countLyrics || !engine.engine) return;
    let live = true;
    const timer = setTimeout(() => {
      engine.engine!.countSyllables(countLyrics).then(
        (n) => live && setEnglishSyllables(n),
        () => live && setEnglishSyllables(null),
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [countLyrics, engine.engine]);

  // What would be rendered now, and does the audio on screen still match it?
  const request = useMemo(
    () => buildRequest({ perf, lang, text, song, edits: currentEdits, englishSyllables }, voice.settings),
    [perf, lang, text, song, currentEdits, englishSyllables, voice.settings],
  );
  const isStale = speech.result !== null && speech.result.key !== request.key;
  // the graph edits the audio on screen only while it is of the same text; a song only while the
  // audio is exactly the current lyrics, melody and tempo (a note's move is added to that note)
  const result = speech.result;
  const editable = result !== null && result.basis === basis && (perf === "speak" || result.key === request.key);

  const handleTextChange = (next: string) => {
    setTexts((all) => ({ ...all, [perf]: { ...all[perf], [lang]: next } }));
    speech.clearError();
  };
  const handleLangChange = (next: InputLanguage) => {
    setLang(next);
    speech.clearError();
  };
  const handlePerfChange = (next: Performance) => {
    setPerf(next);
    speech.clearError();
  };
  const handleSongChange = (next: Partial<SongSettings>) => {
    setSongs((all) => ({ ...all, [lang]: { ...all[lang], ...next } }));
    speech.clearError();
  };

  /** Where to listen from after an edit: the start of the word with the moved syllable or note. */
  const wordStart = (t: number) => {
    const words = result?.score.words ?? [];
    const w = words.find((x) => t >= x.t0 - 1e-6 && t <= x.t1 + 1e-6);
    return Math.max(0, (w?.t0 ?? t) - 0.05);
  };

  /**
   * A change made on the pitch graph. Speech: it becomes part of this text's edits (pitch,
   * syllable lengths, pauses). Song: it is written into the melody text (a note's pitch or
   * beats, a rest after a note). Either way the new version renders and plays from that word.
   */
  const handleLaneChange = (change: LaneChange) => {
    if (!result || !editable) return;
    const t =
      change.kind === "pause"
        ? (result.score.words?.[change.word]?.t0 ?? 0)
        : (result.handles[change.index]?.t0 ?? 0);
    const from = wordStart(t);
    if (perf === "speak") {
      // on top of what is heard (the graph shows the rendered edits)
      const now = result.edits;
      const list = (xs: number[] | undefined, i: number, v: number, neutral: number) => {
        const out = [...(xs ?? [])];
        while (out.length < i) out.push(neutral);
        out[i] = v;
        return out;
      };
      const next: SpeechEdits =
        change.kind === "pitch"
          ? { ...now, pitch: change.values }
          : change.kind === "length"
            ? { ...now, length: list(now.length, change.index, change.value, 1) }
            : { ...now, pause: list(now.pause, change.word, change.value, 0) };
      setEdits((all) => ({ ...all, [basis]: next }));
      void speech.speak(buildRequest({ perf, lang, text, song, edits: next, englishSyllables }, voice.settings), voice.settings, from).then((rendered) => {
        // not rendered (failed or replaced): unless a newer change took its place, the stored edits
        // go back to what is heard, so the next Speak doesn't bring the failed change back
        if (!rendered) setEdits((all) => (all[basis] === next ? { ...all, [basis]: now } : all));
      });
      return;
    }
    // only what changed is rewritten in the melody text (bar lines and the rest stay as typed)
    const melody =
      change.kind === "pitch"
        ? transposeNotes(song.melody, change.values)
        : change.kind === "length"
          ? setNoteBeats(song.melody, change.index, change.value)
          : setRestAfter(song.melody, change.note, change.value);
    const nextSong = { ...song, melody };
    setSongs((all) => ({ ...all, [lang]: nextSong }));
    void speech.speak(buildRequest({ perf, lang, text, song: nextSong, edits: NO_EDITS, englishSyllables }, voice.settings), voice.settings, from);
  };
  const handlePitchReset = () => {
    setEdits((all) => ({ ...all, [basis]: {} }));
    void speech.speak(buildRequest({ perf, lang, text, song, edits: NO_EDITS, englishSyllables }, voice.settings), voice.settings);
  };

  const handlePlayPause = () => {
    if (playback === "playing") {
      player.pause();
      return;
    }
    player.unlock(); // inside the click: allowed to start audio
    player
      .play()
      .then(speech.clearError) // e.g. an earlier "autoplay blocked" message no longer applies
      .catch((err: unknown) => speech.reportError(err instanceof Error ? err.message : String(err)));
  };

  // Entering Manual Mode also cancels a sentence still rendering, or it would start playing over
  // the live instrument when it finishes (the two engines never sound together).
  const handleModeChange = (mode: typeof lab.mode) => {
    if (mode === "manual") speech.cancel();
    lab.setMode(mode);
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      // The file must match the current settings: re-render first if they changed.
      const result = isStale || !speech.result ? await speech.synthesize(request, voice.settings) : speech.result;
      if (result) downloadFile(encodeWav(result.audio, result.sampleRate), wavFilename(result), "audio/wav");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="app">
      <Header status={engine.status} mode={lab.mode} onModeChange={handleModeChange} />
      <main className={`layout layout--${lab.mode}`}>
        <div className="layout__left">
          {speechMode ? (
            <>
              <TextPanel
                text={text}
                lang={lang}
                onLangChange={handleLangChange}
                perf={perf}
                onPerfChange={handlePerfChange}
                song={song}
                onSongChange={handleSongChange}
                melodyValid={"notes" in parseMelody(song.melody)}
                check={request}
                onTextChange={handleTextChange}
                engineStatus={engine.status}
                engineError={engine.error}
                onRetryEngine={engine.retry}
                phase={speech.phase}
                progress={speech.progress}
                playback={playback}
                result={speech.result}
                isStale={isStale}
                error={speech.error}
                onSpeak={() => void speech.speak(request, voice.settings)}
                onCancel={speech.cancel}
                onPlayPause={handlePlayPause}
                onStop={() => player.stop()}
              />
              <VoiceSettingsPanel
                settings={voice.settings}
                isDefault={voice.isDefault}
                onChange={voice.update}
                onPhysicalChange={voice.updatePhysical}
                onReset={voice.reset}
              />
            </>
          ) : (
            <ArticulationControls manual={lab.manual} readout={lab.readout} controls={lab.manualControls} />
          )}
        </div>

        <section className="panel panel--tract layout__tract" aria-label="Vocal tract">
          <VocalTractVisualizer
            mode={lab.mode}
            frame={lab.frame}
            hasSpeech={speech.result !== null}
            manualStatus={lab.manual.status}
            onShape={lab.manualControls.shape}
          />
        </section>

        <div className="layout__right">
          <AnatomyInspector readout={lab.readout} mode={lab.mode} result={speech.result} />
        </div>

        <div className="layout__bottom">
          {speechMode && (
            <PhonemeTimeline
              score={speech.result?.score ?? null}
              notes={speech.result?.notes}
              player={player}
              playback={playback}
              onError={speech.reportError}
              pitch={
                result
                  ? {
                      perf: result.perf,
                      base: result.basePitch,
                      actual: result.score.pitch,
                      handles: result.handles,
                      words: result.score.words ?? [],
                      sounds: result.score.sounds,
                      edits: result.edits,
                      editable: editable && speech.phase !== "synthesizing",
                      onCommit: handleLaneChange,
                      onReset: handlePitchReset,
                    }
                  : undefined
              }
            />
          )}
          <OutputPanel
            live={speechMode ? undefined : lab.manual.phonating}
            result={speech.result}
            player={player}
            playback={playback}
            isStale={isStale}
            canDownload={engine.status === "ready" && speech.phase !== "synthesizing" && (speech.result !== null || !request.error)}
            downloading={downloading}
            onDownload={() => void handleDownload()}
          />
        </div>
      </main>
      <Footer />
    </div>
  );
}
