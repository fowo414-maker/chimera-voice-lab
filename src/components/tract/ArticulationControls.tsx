import type { ArticValues } from "chimera-kit/live";
import { useRef, useState } from "react";
import type { RangeControl } from "../../config/voiceControls";
import { MANUAL_VOWELS, type ManualBody, type ManualVowel } from "../../engine/manual/manualVoice";
import type { ManualState, Readout } from "../../hooks/useChimera";
import { type Store, useStore } from "../../utils/store";
import type { HumanArtic } from "../../vendor/chimera-visual/types";
import { Segmented } from "../controls/Segmented";
import { Slider } from "../controls/Slider";

interface ArticulationControlsProps {
  manual: ManualState;
  readout: Store<Readout | null>;
  controls: {
    setBody: (body: ManualBody) => void;
    vowel: (ipa: ManualVowel) => void;
    shape: (values: ArticValues) => void;
    setTension: (tension: number) => void;
    setMidi: (midi: number) => void;
    togglePhonation: () => void;
    retry: () => void;
  };
}

type ArticKey = "jaw" | "tbX" | "tbY" | "ttCurl" | "lipAp" | "lipProt" | "velum" | "larynx";

const f2 = (v: number) => v.toFixed(2);
/** Ranges are the engine's own (ARTIC_SPECS in chimera's anatomy/human.rs). */
const ARTIC: { key: ArticKey; label: string; control: RangeControl; hint: string }[] = [
  { key: "jaw", label: "Jaw opening", control: { min: -0.1, max: 2.6, step: 0.01, format: f2 }, hint: "Rotates the mandible about its joint (cm at the incisors)." },
  { key: "tbX", label: "Tongue front ↔ back", control: { min: 1.0, max: 4.8, step: 0.01, format: f2 }, hint: "Tongue body centre, back (1) to front (4.8) cm." },
  { key: "tbY", label: "Tongue low ↔ high", control: { min: 4.8, max: 9.2, step: 0.01, format: f2 }, hint: "Tongue body height (cm)." },
  { key: "ttCurl", label: "Tongue tip curl", control: { min: 0, max: 1, step: 0.01, format: f2 }, hint: "Curls the blade up (retroflex). Tip position follows the tongue body and jaw." },
  { key: "lipAp", label: "Lip opening", control: { min: -0.4, max: 2.4, step: 0.01, format: f2 }, hint: "Below 0 the lips press together." },
  { key: "lipProt", label: "Lip protrusion", control: { min: -0.2, max: 1.5, step: 0.01, format: f2 }, hint: "Rounds and pushes the lips forward." },
  { key: "velum", label: "Velum (soft palate)", control: { min: -0.25, max: 1.4, step: 0.01, format: f2 }, hint: "Above 0 opens the port to the nose." },
  { key: "larynx", label: "Larynx height", control: { min: -1.6, max: 1.6, step: 0.01, format: f2 }, hint: "Raises/lowers the voice box (shortens/lengthens the tract)." },
];

const BODIES: { value: ManualBody; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "child", label: "Child" },
];

const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const PITCH: RangeControl = { min: 36, max: 79, step: 0.1, format: (m) => `${midiToHz(m).toFixed(0)} Hz` };
const TENSION: RangeControl = { min: 0, max: 1, step: 0.01, format: f2 };
const HOLD_MS = 600;

/**
 * Manual Mode controls. Every control calls the live CHIMERA engine (shape / vowel / source /
 * noteOn·bend); nothing here changes only the picture. Slider positions show the articulators the
 * engine reports back (they glide to a target, as real muscles do), except while being moved.
 */
export function ArticulationControls({ manual, readout, controls }: ArticulationControlsProps) {
  const r = useStore(readout);
  const [local, setLocal] = useState<Partial<Record<ArticKey, number>>>({});
  const touched = useRef<Partial<Record<ArticKey, number>>>({});
  const ready = manual.status === "ready";

  const value = (key: ArticKey, artic: HumanArtic | undefined) => {
    const t = touched.current[key];
    if (t !== undefined && performance.now() - t < HOLD_MS && local[key] !== undefined) return local[key]!;
    return artic?.[key] ?? 0;
  };

  return (
    <section className="panel panel--manual" aria-labelledby="manual-title">
      <div className="panel__head">
        <h2 id="manual-title" className="panel__title">
          Manual articulation
        </h2>
        <span className={`badge badge--${manual.status === "ready" ? "ready" : manual.status === "error" ? "error" : "loading"}`} role="status">
          <span className="badge__dot" aria-hidden="true" />
          {manual.status === "ready" ? "Live engine" : manual.status === "error" ? "Engine error" : "Starting…"}
        </span>
      </div>
      {manual.error && (
        <div className="alert alert--error" role="alert">
          {manual.error}
          {manual.status === "error" && (
            <button type="button" className="button button--small" onClick={controls.retry}>
              Retry
            </button>
          )}
        </div>
      )}

      <div className="manual__voice">
        <button type="button" className={`button ${manual.phonating ? "button--danger" : "button--primary"}`} disabled={!ready} onClick={controls.togglePhonation} aria-pressed={manual.phonating}>
          {manual.phonating ? "Stop voice" : "Start voice"}
        </button>
        <Segmented label="Body" value={manual.body} options={BODIES} onChange={controls.setBody} />
      </div>

      <div className="field">
        <span className="field__label">Vowel (engine targets)</span>
        <div className="vowels" role="group" aria-label="Vowels">
          {MANUAL_VOWELS.map((v) => (
            <button key={v} type="button" className="vowel" disabled={!ready} onClick={() => controls.vowel(v)}>
              /{v}/
            </button>
          ))}
        </div>
      </div>

      <Slider label="Pitch" value={manual.midi} control={PITCH} onChange={controls.setMidi} disabled={!ready} hint="The held note's fundamental frequency." />
      <Slider label="Vocal fold tension" value={manual.tension} control={TENSION} onChange={controls.setTension} disabled={!ready} hint="0 lax/breathy … 1 pressed." />

      <div className="manual__artic">
        {ARTIC.map((a) => (
          <Slider
            key={a.key}
            label={a.label}
            value={value(a.key, r?.artic)}
            control={a.control}
            disabled={!ready}
            hint={a.hint}
            onChange={(v) => {
              touched.current[a.key] = performance.now();
              setLocal((l) => ({ ...l, [a.key]: v }));
              controls.shape({ [a.key]: v });
            }}
          />
        ))}
      </div>
      <p className="manual__note">
        Drag the handles on the tongue, jaw, lips, velum and larynx in the picture too. The tongue tip has no handle: the live engine in
        chimera-kit 0.1.0 ignores tip-position targets (measured), so it moves with the tongue body and jaw.
      </p>
    </section>
  );
}
