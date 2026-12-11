import type { Readout } from "../../hooks/useChimera";
import { RULE_NAMES } from "../../lang/korean/hangul";
import type { SynthesisResult } from "../../types/voice";
import { formatTime } from "../../utils/format";
import { type Store, useStore } from "../../utils/store";

interface AnatomyInspectorProps {
  readout: Store<Readout | null>;
  mode: "speech" | "manual";
  /** For Korean / IPA input: where each sound came from. */
  result?: SynthesisResult | null;
}

const LARYNGEAL = { lax: "lax (평음)", aspirated: "aspirated (격음)", tense: "tense (경음)" };

const STRESS = ["unstressed", "primary stress", "secondary stress"];

/** Current sound, its articulation, and the engine's physical state, updated ~10× per second. */
export function AnatomyInspector({ readout, mode, result }: AnatomyInspectorProps) {
  const r = useStore(readout);
  // the note must belong to the sound shown: for one frame after new audio loads, the readout
  // can still carry the previous score's sound index
  const candidate = r?.sound && result?.notes ? (result.notes[r.sound.index] ?? null) : null;
  const note = candidate && r?.sound && candidate.engine === r.sound.ipa ? candidate : null;
  const lang = result?.lang ?? "en";

  return (
    <section className="panel panel--inspector" aria-labelledby="inspector-title" aria-live="off">
      <div className="panel__head">
        <h2 id="inspector-title" className="panel__title">
          {mode === "speech" ? "Now speaking" : "Live state"}
        </h2>
      </div>

      {mode === "speech" && (
        <div className="phone-card">
          <div className="phone-card__ipa" aria-label="Current sound in IPA">
            {r?.sound ? (r.sound.ipa === "_" ? "—" : `/${r.sound.ipa}/`) : "—"}
          </div>
          <div className="phone-card__meta">
            <span className="phone-card__word">{r?.word ? `“${r.word}”` : r?.sound ? "(pause)" : "Not playing"}</span>
            <span>{r?.sound?.info.name ?? ""}</span>
          </div>
          <div className="phone-card__progress" role="progressbar" aria-label="Position within the sound" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((r?.sound?.progress ?? 0) * 100)}>
            <span style={{ width: `${(r?.sound?.progress ?? 0) * 100}%` }} />
          </div>
        </div>
      )}

      {mode === "speech" && (
        <dl className="facts">
          <Fact label="Place" value={r?.sound ? r.sound.info.place : "—"} />
          <Fact label="Manner" value={r?.sound ? r.sound.info.manner : "—"} />
          <Fact label="Voicing" value={r?.sound ? (r.sound.info.manner === "silence" ? "—" : r.sound.info.voiced ? "voiced" : "voiceless") : "—"} />
          <Fact label="Nasal" value={r?.sound ? (r.sound.info.nasal ? "yes (velum lowered)" : "no") : "—"} />
          {lang !== "ko" && <Fact label="Stress" value={r?.sound?.stress !== undefined ? STRESS[r.sound.stress] : "—"} note={lang === "ipa" ? "as typed (ˈ ˌ): a pitch peak" : undefined} />}
          <Fact label="Sound span" value={r?.sound ? `${formatTime(r.sound.t0)} – ${formatTime(r.sound.t1)} (${Math.round((r.sound.t1 - r.sound.t0) * 1000)} ms)` : "—"} />
          <Fact label="Time" value={r ? `${formatTime(r.time)} / ${formatTime(r.duration)}` : "—"} />
        </dl>
      )}
      {mode === "speech" && r?.sound && <p className="facts__gesture">{r.sound.info.gesture}</p>}

      {mode === "speech" && lang !== "en" && note && (
        <>
          <h3 className="facts__title">{lang === "ko" ? "From the Hangul" : "From the IPA"}</h3>
          <dl className="facts">
            {note.syllable && (
              <Fact label="Syllable" value={note.syllable.sounded !== note.syllable.written ? `${note.syllable.written} → [${note.syllable.sounded}]` : note.syllable.written} note="written → pronounced" />
            )}
            <Fact
              label={lang === "ko" ? "Letter" : "Typed"}
              value={note.grapheme || "(glide)"}
              note={note.role === "aspiration" ? "this [h] is its aspiration" : note.role === "tense-release" ? "this [ʔ] makes it unaspirated" : undefined}
            />
            {note.laryngeal && <Fact label="Series" value={LARYNGEAL[note.laryngeal]} />}
            <Fact
              label="Sound"
              value={note.substitute ? `/${note.target}/ → /${note.engine}/ ⚠` : `/${note.target}/`}
              note={note.substitute ? `/${note.target}/ is not in this engine build: nearest it has` : undefined}
            />
            {note.rules && note.rules.length > 0 && <Fact label="Rules" value={[...new Set(note.rules)].map((id) => RULE_NAMES[id].ko).join(", ")} note="표준 발음법" />}
          </dl>
        </>
      )}

      <h3 className="facts__title">Source</h3>
      <dl className="facts">
        <Fact label="F0" value={r && r.f0 > 0 ? `${r.f0.toFixed(0)} Hz` : "—"} note={mode === "speech" ? "planned pitch" : "engine"} />
        <Fact
          label="Vocal folds"
          value={r ? (r.voiced ? (mode === "speech" ? "voiced" : "vibrating") : mode === "speech" ? "voiceless / silent" : "not vibrating") : "—"}
          note={mode === "speech" ? "from the sound's voicing (no glottis data in speech)" : "engine voicing"}
        />
      </dl>

      <h3 className="facts__title">Tract (engine)</h3>
      <dl className="facts">
        <Fact label="Narrowest" value={r ? (r.constriction.area <= 0.0005 ? `closed · ${r.constriction.where}` : `${r.constriction.area.toFixed(2)} cm² · ${r.constriction.where}`) : "—"} />
        <Fact label="Velum port" value={r ? `${r.velumPort.toFixed(2)} cm²` : "—"} note={r && r.velumPort > 0.05 ? "open to the nose" : "closed"} />
        <Fact label="Jaw opening" value={r ? r.artic.jaw.toFixed(2) : "—"} />
        <Fact label="Tongue body" value={r ? `${r.artic.tbX.toFixed(2)}, ${r.artic.tbY.toFixed(2)}` : "—"} note="front, height (cm)" />
        <Fact label="Lip aperture" value={r ? r.artic.lipAp.toFixed(2) : "—"} note={r ? `protrusion ${r.artic.lipProt.toFixed(2)}` : undefined} />
        <Fact label="Larynx height" value={r ? r.artic.larynx.toFixed(2) : "—"} />
      </dl>

      <h3 className="facts__title">Air</h3>
      <dl className="facts">
        <Fact
          label="Pressure peak"
          value={r ? `${(r.maxPressure / (r.pressureKind === "mean" ? 980.665 : 1)).toFixed(r.pressureKind === "mean" ? 1 : 0)} ${r.pressureKind === "mean" ? "cmH₂O" : "dyn/cm²"}` : "—"}
          note={r ? (r.pressureKind === "mean" ? "engine pressures, ±20 ms mean" : "sound pressure RMS, engine") : undefined}
        />
        <Fact label="Airflow" value={r ? `${r.flow.toFixed(0)} cm³/s` : "—"} note={r ? (r.flowEstimated ? "estimate" : "engine") : undefined} />
        <Fact label="Nasal flow" value={r ? `${r.nasalFlow.toFixed(0)} cm³/s` : "—"} note={r ? (r.flowEstimated ? "estimate" : "engine (junction balance)") : undefined} />
        {r?.lungPressure != null && (
          <Fact label="Lung pressure" value={`${(r.lungPressure / 980.665).toFixed(1)} cmH₂O`} note={r.lungMeasured ? "estimate: peak pressure behind a closure" : "assumed (live engine value)"} />
        )}
      </dl>
    </section>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}
