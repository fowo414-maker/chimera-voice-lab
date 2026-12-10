import { useMemo, useState } from "react";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { OutputPanel } from "./components/OutputPanel";
import { TextPanel } from "./components/TextPanel";
import { VoiceSettingsPanel } from "./components/VoiceSettingsPanel";
import { AnatomyInspector } from "./components/tract/AnatomyInspector";
import { ArticulationControls } from "./components/tract/ArticulationControls";
import { PhonemeTimeline } from "./components/tract/PhonemeTimeline";
import { VocalTractVisualizer } from "./components/tract/VocalTractVisualizer";
import { EXAMPLES } from "./data/examples";
import type { InputLanguage } from "./lang";
import { renderKey } from "./engine/voiceOptions";
import { useAudioPlayer } from "./hooks/useAudioPlayer";
import { useChimera } from "./hooks/useChimera";
import { useChimeraEngine } from "./hooks/useChimeraEngine";
import { useSpeech } from "./hooks/useSpeech";
import { useVoiceSettings } from "./hooks/useVoiceSettings";
import type { SynthesisResult } from "./types/voice";
import { downloadFile } from "./utils/download";
import { checkText } from "./utils/text";
import { encodeWav } from "./utils/wav";

function wavFilename(result: SynthesisResult): string {
  const { body, mood } = result.settings;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `chimera-${body}-${mood}-${stamp}.wav`;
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
  // each input language keeps its own text, so switching back finds it again
  const [lang, setLang] = useState<InputLanguage>("en");
  const [texts, setTexts] = useState<Record<InputLanguage, string>>({ en: EXAMPLES.en[0].text, ko: EXAMPLES.ko[0].text, ipa: EXAMPLES.ipa[0].text });
  const text = texts[lang];
  const [downloading, setDownloading] = useState(false);
  const lab = useChimera(player, speech.result);
  const speechMode = lab.mode === "speech";

  // Does the audio on screen still match the current text and settings?
  const check = useMemo(() => checkText(text, lang), [text, lang]);
  const isStale = speech.result !== null && speech.result.key !== renderKey(check.text, voice.settings, lang);

  const handleTextChange = (next: string) => {
    setTexts((all) => ({ ...all, [lang]: next }));
    speech.clearError();
  };
  const handleLangChange = (next: InputLanguage) => {
    setLang(next);
    speech.clearError();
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
      const result = isStale || !speech.result ? await speech.synthesize(text, voice.settings, lang) : speech.result;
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
                check={check}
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
                onSpeak={() => void speech.speak(text, voice.settings, lang)}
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
            <PhonemeTimeline score={speech.result?.score ?? null} notes={speech.result?.notes} player={player} playback={playback} onError={speech.reportError} />
          )}
          <OutputPanel
            live={speechMode ? undefined : lab.manual.phonating}
            result={speech.result}
            player={player}
            playback={playback}
            isStale={isStale}
            canDownload={engine.status === "ready" && speech.phase !== "synthesizing" && (speech.result !== null || !check.error)}
            downloading={downloading}
            onDownload={() => void handleDownload()}
          />
        </div>
      </main>
      <Footer />
    </div>
  );
}
