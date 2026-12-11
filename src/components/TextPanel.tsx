import { EXAMPLES, SONG_EXAMPLES } from "../data/examples";
import type { RenderRequest, Performance } from "../engine/renderInput";
import type { InputLanguage } from "../lang";
import { RULE_NAMES } from "../lang/korean/hangul";
import { fitMelody, formatMelody, MAX_BPM, MIN_BPM, parseMelody, type SongSettings } from "../lang/song";
import type { EngineStatus, PlaybackState, SynthesisPhase, SynthesisResult } from "../types/voice";
import { formatTime } from "../utils/format";
import { MAX_TEXT_LENGTH } from "../utils/text";
import { Segmented } from "./controls/Segmented";

interface TextPanelProps {
  text: string;
  lang: InputLanguage;
  onLangChange: (lang: InputLanguage) => void;
  perf: Performance;
  onPerfChange: (perf: Performance) => void;
  song: SongSettings;
  onSongChange: (song: Partial<SongSettings>) => void;
  melodyValid: boolean;
  /** What would be rendered now (buildRequest), computed once by the caller. */
  check: RenderRequest;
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
  return { tone: "neutral", text: p.perf === "sing" ? "Engine ready. Type lyrics, write the melody and press Sing." : "Engine ready. Type a sentence and press Speak." };
}

export function TextPanel(props: TextPanelProps) {
  const { text, lang, perf, check, onTextChange, engineStatus, phase, playback, result, isStale } = props;
  const singing = perf === "sing";
  const status = describeStatus(props);
  const synthesizing = phase === "synthesizing";
  const canSpeak = engineStatus === "ready" && !check.error;
  const length = text.length;

  return (
    <section className="panel panel--input" aria-labelledby="input-title">
      <div className="panel__head">
        <h2 id="input-title" className="panel__title">
          <span className="panel__index">01</span> {singing ? "Lyrics" : "Text"}
        </h2>
        <Segmented
          label="Input language"
          value={lang}
          onChange={props.onLangChange}
          options={[
            { value: "en", label: "English", hint: "English text, read by chimera-kit's own planner" },
            { value: "ko", label: "한국어", hint: "Hangul, read by this lab's Korean front end (CHIMERA's Korean sound rules)" },
            { value: "ipa", label: "IPA", hint: "IPA sounds typed directly; only sounds this engine build has" },
          ]}
        />
      </div>

      <div className="perf-row">
        <Segmented
          label="Speak or sing"
          value={perf}
          onChange={props.onPerfChange}
          options={[
            { value: "speak", label: "Speak", hint: "Say the text, with the planned intonation (move it on the pitch graph)" },
            { value: "sing", label: "Sing", hint: "Sing the lyrics on a melody, one note per syllable" },
          ]}
        />
        <span className="perf-row__hint">{singing ? "one note per syllable · ~ holds the previous vowel · r in the melody rests" : "the graph below the tract reshapes pitch, syllable lengths and pauses"}</span>
      </div>

      <div className="field">
        <textarea
          className="textarea"
          value={text}
          maxLength={MAX_TEXT_LENGTH}
          rows={6}
          spellCheck={false}
          placeholder={singing ? LYRICS_PLACEHOLDER[lang] : PLACEHOLDER[lang]}
          aria-label={singing ? "Lyrics to sing" : "Text to synthesize"}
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
          <span className={check.warning ? "text-warn" : ""}>{check.warning ?? (singing ? "Ctrl + Enter to sing" : "Ctrl + Enter to speak")}</span>
          <span className={length >= MAX_TEXT_LENGTH ? "text-warn" : ""}>
            {length} / {MAX_TEXT_LENGTH}
          </span>
        </div>
      </div>

      {singing && <SongFields {...props} />}

      <div className="examples">
        <span className="examples__label">Examples</span>
        <div className="examples__list">
          {singing &&
            SONG_EXAMPLES[lang].map((example) => (
              <button
                key={example.label}
                type="button"
                className="chip"
                title={`${example.lyrics} · ${example.melody}`}
                onClick={() => {
                  onTextChange(example.lyrics);
                  props.onSongChange({ melody: example.melody, bpm: example.bpm });
                }}
              >
                {example.label}
              </button>
            ))}
          {!singing && EXAMPLES[lang].map((example) => (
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
          {singing ? (result && !isStale && !synthesizing ? "Sing again" : "Sing") : result && !isStale && !synthesizing ? "Speak again" : "Speak"}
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

      {lang !== "en" && check.prepared && check.prepared.words.length > 0 && <Pronunciation check={check} lang={lang} />}
      {singing && check.error && <p className="note note--warn">{check.error}</p>}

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
        <p className="note">{singing ? "Lyrics, melody or settings changed since the last render. Sing to hear the new version." : "Text or settings changed since the last render. Speak to hear the new version."}</p>
      )}
    </section>
  );
}

const PLACEHOLDER: Record<InputLanguage, string> = {
  en: "Type an English sentence…",
  ko: "한국어 문장을 입력하세요… (Hangul and numbers)",
  ipa: "Type IPA, e.g. /həˈloʊ/ or an.njʌŋ.ha.se.jo — ˈ stress, ː long, ʰ aspirated, ˭ unaspirated",
};

const LYRICS_PLACEHOLDER: Record<InputLanguage, string> = {
  en: "Lyrics, one note per syllable: twin-kle twin-kle lit-tle star (a hyphen splits a word, ~ holds)",
  ko: "가사를 입력하세요: 한 음절에 한 음 (~ 는 앞 모음을 다음 음까지 끌기)",
  ipa: "IPA lyrics, one vowel per note: la la ˈlaɪ ~ lo",
};

/**
 * The melody the lyrics are sung on: notes as text (C4:1 D4:0.5, chimera-kit's notation), the
 * tempo and the vibrato; and whether there is one note per syllable.
 */
function SongFields(props: TextPanelProps) {
  const { song, onSongChange, check, melodyValid } = props;
  const parsed = parseMelody(song.melody);
  const notes = "notes" in parsed ? parsed.notes : null;
  const syllables = check.syllables;
  const mismatch = notes !== null && syllables !== null && syllables !== undefined && syllables > 0 && syllables !== notes.length;
  return (
    <div className="song">
      <label className="song__melody">
        <span className="song__label">Melody</span>
        <input
          className={`input${melodyValid ? "" : " is-invalid"}`}
          value={song.melody}
          spellCheck={false}
          aria-label="Melody: notes with their lengths in beats, e.g. C4 D4:0.5 E4:2; r:1 is a one-beat rest"
          placeholder="C4 D4:0.5 r E4:2  (note:beats · r:beats rest)"
          onChange={(e) => onSongChange({ melody: e.target.value })}
        />
      </label>
      <div className="song__row">
        <label className="song__num">
          <span className="song__label">BPM</span>
          <input
            className="input"
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            value={song.bpm}
            onChange={(e) => onSongChange({ bpm: Number(e.target.value) })}
          />
        </label>
        <label className="song__num">
          <span className="song__label">Vibrato</span>
          <input type="range" min={0} max={100} step={5} value={song.vibrato} aria-label="Vibrato depth in cents" onChange={(e) => onSongChange({ vibrato: Number(e.target.value) })} />
          <span className="song__value">{song.vibrato} ¢</span>
        </label>
        <span className={`song__count${mismatch ? " text-warn" : ""}`} title="One note per syllable">
          {syllables === null || syllables === undefined ? "counting syllables…" : `${syllables} syllable${syllables === 1 ? "" : "s"}`} · {notes ? `${notes.length} note${notes.length === 1 ? "" : "s"}` : "melody?"}
        </span>
        {mismatch && (
          <button
            type="button"
            className="button button--small"
            title="Drop extra notes, or repeat the last note for the syllables without one"
            onClick={() => onSongChange({ melody: formatMelody(fitMelody(notes!, syllables!)) })}
          >
            Fit melody
          </button>
        )}
      </div>
      <p className="song__help">The notes set the pitch and BPM the timing, so the Pitch and Speed settings don&apos;t apply to singing; body, voice quality and mood do. Drag a note on the pitch graph to change it.</p>
    </div>
  );
}

const MAX_WORDS_SHOWN = 14;

/**
 * How our front end reads the text, before anything is rendered: each word as written, as
 * pronounced (Korean), its IPA, the rules that changed it and the sounds this engine lacks (⚠).
 */
function Pronunciation({ check, lang }: { check: RenderRequest; lang: InputLanguage }) {
  const words = check.prepared!.words;
  const shown = words.slice(0, MAX_WORDS_SHOWN);
  return (
    <details className="pron" open>
      <summary className="pron__title">
        {lang === "ko" ? "Pronunciation (G2P)" : "Sounds"} <small>{lang === "ko" ? "how the text will be pronounced, in the engine's sounds" : "the sounds the engine will be asked to say"}</small>
      </summary>
      <ol className="pron__words">
        {shown.map((w, i) => (
          <li key={i} className="pron__word">
            <span className="pron__written">{w.written}</span>
            {w.sounded && w.sounded !== w.written && <span className="pron__sounded">[{w.sounded}]</span>}
            <code className="pron__ipa" title={w.substitutes.length ? `Pronunciation: /${w.ipa}/ · engine: /${w.engineIpa}/` : undefined}>
              /{w.engineIpa}/{w.substitutes.length > 0 && <span className="pron__warn" title={`Not in this engine build: ${w.substitutes.join(", ")}`}> ⚠</span>}
            </code>
            {w.rules.length > 0 && (
              <span className="pron__rules">
                {[...new Map(w.rules.map((r) => [r.id, r])).values()].map((r) => (
                  <span key={r.id} className="pron__rule" title={`${RULE_NAMES[r.id].en}: ${w.rules.filter((x) => x.id === r.id).map((x) => x.detail).join(", ")}`}>
                    {RULE_NAMES[r.id].ko}
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ol>
      {words.length > shown.length && <p className="pron__more">+ {words.length - shown.length} more words</p>}
      {lang === "ko" && (
        <p className="pron__legend">
          kʰ aspirated (+ [h]) · k͈ tense (+ a brief [ʔ]): this engine can&apos;t set aspiration per sound · k.k͈ a coda
          stop before the same stop is one long closure · ⚠ a sound this engine build lacks, replaced by the nearest it has
          (tɕ→tʃ, dʑ→dʒ, ɕ→ʃ)
        </p>
      )}
    </details>
  );
}
