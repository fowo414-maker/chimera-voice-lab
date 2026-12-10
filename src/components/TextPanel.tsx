import { EXAMPLE_SENTENCES } from "../data/examples";
import type { EngineStatus, PlaybackState, SynthesisPhase, SynthesisResult } from "../types/voice";
import { formatTime } from "../utils/format";
import { checkText, MAX_TEXT_LENGTH } from "../utils/text";

interface TextPanelProps {
  text: string;
  onTextChange: (text: string) => void;
  engineStatus: EngineStatus;
  engineError: string | null;
  onRetryEngine: () => void;
  phase: SynthesisPhase;
  progress: number;
  playback: PlaybackState;
  result: SynthesisResult | null;
  isStale: boolean;
  error: string | null;
  onSpeak: () => void;
  onCancel: () => void;
  onPlayPause: () => void;
  onStop: () => void;
}

type Tone = "neutral" | "active" | "error";

function describeStatus(p: TextPanelProps): { tone: Tone; text: string } {
  if (p.engineStatus === "loading") return { tone: "active", text: "Loading CHIMERA engine (WebAssembly + pronouncing dictionary)…" };
  if (p.engineStatus === "error") return { tone: "error", text: p.engineError ?? "The engine failed to load." };
  if (p.error) return { tone: "error", text: p.error };
  if (p.phase === "synthesizing") return { tone: "active", text: `Synthesizing… ${p.progress.toFixed(2)} s of audio computed` };
  if (p.playback === "playing") return { tone: "active", text: "Playing" };
  if (p.playback === "paused") return { tone: "neutral", text: "Paused" };
  if (p.result) {
    const { durationSec, renderMs } = p.result;
    const speed = durationSec / (renderMs / 1000);
    return {
      tone: "neutral",
      text: `Ready · ${formatTime(durationSec)} rendered in ${Math.round(renderMs)} ms (${speed.toFixed(1)}× real time)`,
    };
  }
  return { tone: "neutral", text: "Engine ready. Type a sentence and press Speak." };
}

export function TextPanel(props: TextPanelProps) {
  const { text, onTextChange, engineStatus, phase, playback, result, isStale } = props;
  const check = checkText(text);
  const status = describeStatus(props);
  const synthesizing = phase === "synthesizing";
  const canSpeak = engineStatus === "ready" && !check.error;
  const length = text.length;

  return (
    <section className="panel panel--input" aria-labelledby="input-title">
      <div className="panel__head">
        <h2 id="input-title" className="panel__title">
          <span className="panel__index">01</span> Text
        </h2>
        <span className="panel__aside">English only</span>
      </div>

      <div className="field">
        <textarea
          className="textarea"
          value={text}
          maxLength={MAX_TEXT_LENGTH}
          rows={6}
          spellCheck={false}
          placeholder="Type an English sentence…"
          aria-label="Text to synthesize"
          aria-describedby="text-meta"
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl/⌘ + Enter speaks: a key press is a user gesture, so audio may start.
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSpeak) {
              e.preventDefault();
              props.onSpeak();
            }
          }}
        />
        <div id="text-meta" className="field__meta">
          <span className={check.warning ? "text-warn" : ""}>{check.warning ?? "Ctrl + Enter to speak"}</span>
          <span className={length >= MAX_TEXT_LENGTH ? "text-warn" : ""}>
            {length} / {MAX_TEXT_LENGTH}
          </span>
        </div>
      </div>

      <div className="examples">
        <span className="examples__label">Examples</span>
        <div className="examples__list">
          {EXAMPLE_SENTENCES.map((example) => (
            <button
              key={example.label}
              type="button"
              className="chip"
              title={example.text}
              onClick={() => onTextChange(example.text)}
            >
              {example.label}
            </button>
          ))}
        </div>
      </div>

      <div className="transport">
        <button type="button" className="button button--primary" disabled={!canSpeak} onClick={props.onSpeak}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 6v4h3l4 3V3L5 6H2zm9.5-1.5a5 5 0 010 7M10 6.5a2.2 2.2 0 010 3" />
          </svg>
          {result && !isStale && !synthesizing ? "Speak again" : "Speak"}
        </button>
        {synthesizing ? (
          <button type="button" className="button" onClick={props.onCancel}>
            Cancel
          </button>
        ) : (
          <>
            <button type="button" className="button" disabled={!result} onClick={props.onPlayPause}>
              {playback === "playing" ? "Pause" : playback === "paused" ? "Resume" : "Play"}
            </button>
            <button type="button" className="button" disabled={!result || playback === "stopped"} onClick={props.onStop}>
              Stop
            </button>
          </>
        )}
      </div>

      {synthesizing && <div className="progress" aria-hidden="true" />}

      <div className={`status status--${status.tone}`} role="status" aria-live="polite">
        <span className="status__dot" aria-hidden="true" />
        <span>{status.text}</span>
        {engineStatus === "error" && (
          <button type="button" className="button button--small" onClick={props.onRetryEngine}>
            Retry
          </button>
        )}
      </div>
      {isStale && !synthesizing && (
        <p className="note">Text or settings changed since the last render. Speak to hear the new version.</p>
      )}
    </section>
  );
}
