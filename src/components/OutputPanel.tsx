import type { AudioPlayer } from "../engine/audioPlayer";
import type { PlaybackState, SynthesisResult } from "../types/voice";
import { formatTime } from "../utils/format";
import { LiveScope } from "./visualizers/LiveScope";
import { SpectrogramView } from "./visualizers/SpectrogramView";
import { SpectrumView } from "./visualizers/SpectrumView";
import { WaveformView } from "./visualizers/WaveformView";

interface OutputPanelProps {
  result: SynthesisResult | null;
  player: AudioPlayer;
  playback: PlaybackState;
  isStale: boolean;
  canDownload: boolean;
  downloading: boolean;
  onDownload: () => void;
  /** Overrides when the live views run (Manual Mode: while the instrument sounds). */
  live?: boolean;
}

export function OutputPanel({ result, player, playback, isStale, canDownload, downloading, onDownload, live }: OutputPanelProps) {
  const playing = live ?? playback === "playing";
  const audio = result?.audio ?? null;
  const sampleRate = result?.sampleRate ?? 48000;

  return (
    <section className="panel panel--output" aria-labelledby="output-title">
      <div className="panel__head">
        <h2 id="output-title" className="panel__title">
          <span className="panel__index">03</span> Output
        </h2>
        <div className="output-actions">
          {result && (
            <dl className="readout">
              <div>
                <dt>Length</dt>
                <dd>{formatTime(result.durationSec)}</dd>
              </div>
              <div>
                <dt>Rate</dt>
                <dd>{(result.sampleRate / 1000).toFixed(1)} kHz</dd>
              </div>
              <div>
                <dt>Samples</dt>
                <dd>{result.audio.length.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>PCM 16-bit mono</dd>
              </div>
            </dl>
          )}
          <button type="button" className="button button--primary" disabled={!canDownload || downloading} onClick={onDownload}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2v8m0 0L4.5 6.5M8 10l3.5-3.5M2.5 13.5h11" />
            </svg>
            {downloading ? "Rendering…" : isStale ? "Render & download WAV" : "Download WAV"}
          </button>
        </div>
      </div>

      <figure className="viz-block">
        <figcaption className="viz-block__caption">
          <span>Waveform</span>
          <span className="viz-block__hint">click to seek</span>
        </figcaption>
        <WaveformView audio={audio} sampleRate={sampleRate} player={player} playback={playback} />
      </figure>

      <div className="viz-grid">
        <figure className="viz-block">
          <figcaption className="viz-block__caption">
            <span>Oscilloscope</span>
            <span className={`viz-block__live${playing ? " is-on" : ""}`}>live</span>
          </figcaption>
          <LiveScope player={player} active={playing} />
        </figure>
        <figure className="viz-block">
          <figcaption className="viz-block__caption">
            <span>Spectrum · dB / Hz</span>
            <span className={`viz-block__live${playing ? " is-on" : ""}`}>live</span>
          </figcaption>
          <SpectrumView player={player} active={playing} />
        </figure>
        <figure className="viz-block">
          <figcaption className="viz-block__caption">
            <span>Spectrogram · 0–8 kHz</span>
            <span className="viz-block__hint">formants</span>
          </figcaption>
          <SpectrogramView audio={audio} sampleRate={sampleRate} player={player} playback={playback} />
        </figure>
      </div>
    </section>
  );
}
