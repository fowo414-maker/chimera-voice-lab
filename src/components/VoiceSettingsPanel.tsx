import { type Delivery, MOODS, type Mood } from "chimera-kit";
import {
  BODY_OPTIONS,
  INTENSITY_CONTROL,
  MOOD_OPTIONS,
  PHYSICAL_CONTROLS,
  type PhysicalControl,
  PITCH_CONTROL,
  RATE_CONTROL,
} from "../config/voiceControls";
import type { PhysicalParam, VoiceSettings } from "../types/voice";
import { Segmented } from "./controls/Segmented";
import { Slider } from "./controls/Slider";

interface VoiceSettingsPanelProps {
  settings: VoiceSettings;
  isDefault: boolean;
  onChange: <K extends keyof VoiceSettings>(key: K, value: VoiceSettings[K]) => void;
  onPhysicalChange: (key: PhysicalParam, value: number | null) => void;
  onReset: () => void;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Labels for a mood's numbers, as chimera-kit's Delivery type documents them. */
const DELIVERY_FIELDS: { key: keyof Delivery; label: string; format: (v: number) => string }[] = [
  { key: "rate", label: "rate", format: (v) => `${v}×` },
  { key: "pitch", label: "pitch", format: (v) => `${v > 0 ? "+" : ""}${v} st` },
  { key: "range", label: "range", format: (v) => `${v}×` },
  { key: "gain", label: "gain", format: (v) => `${v > 0 ? "+" : ""}${v} dB` },
  { key: "breath", label: "breath", format: (v) => `${v > 0 ? "+" : ""}${v}` },
  { key: "tension", label: "tension", format: (v) => `${v > 0 ? "+" : ""}${v}` },
  { key: "pauses", label: "pauses", format: (v) => `${v}×` },
];

function MoodDetails({ mood }: { mood: Mood }) {
  const delivery: Delivery = MOODS[mood];
  const fields = DELIVERY_FIELDS.filter((f) => delivery[f.key] !== undefined);
  if (fields.length === 0) return <p className="mood-details">No change from the neutral reading.</p>;
  return (
    <dl className="mood-details">
      {fields.map((f) => (
        <div key={f.key}>
          <dt>{f.label}</dt>
          <dd>{f.format(delivery[f.key]!)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PhysicalRow({
  control,
  value,
  onChange,
}: {
  control: PhysicalControl;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const overridden = value !== null;
  return (
    <Slider
      label={control.label}
      control={control}
      value={value ?? control.initial}
      disabled={!overridden}
      valueText={overridden ? undefined : "body default"}
      hint={control.description}
      onChange={onChange}
      leading={
        <input
          type="checkbox"
          className="toggle"
          checked={overridden}
          aria-label={`Override ${control.label}`}
          title={overridden ? "Return to the body's own value" : "Override the body's own value"}
          onChange={(e) => onChange(e.target.checked ? control.initial : null)}
        />
      }
    />
  );
}

export function VoiceSettingsPanel({ settings, isDefault, onChange, onPhysicalChange, onReset }: VoiceSettingsPanelProps) {
  const groups = [
    { id: "source", title: "Voice source · vocal folds", controls: PHYSICAL_CONTROLS.filter((c) => c.group === "source") },
    { id: "anatomy", title: "Anatomy · vocal tract", controls: PHYSICAL_CONTROLS.filter((c) => c.group === "anatomy") },
  ];

  return (
    <section className="panel panel--settings" aria-labelledby="settings-title">
      <div className="panel__head">
        <h2 id="settings-title" className="panel__title">
          <span className="panel__index">02</span> Voice
        </h2>
        <button type="button" className="button button--small" onClick={onReset} disabled={isDefault}>
          Reset
        </button>
      </div>

      <div className="settings-col">
      <div className="settings-group">
        <h3 className="settings-group__title">Body</h3>
        <Segmented label="Body" value={settings.body} options={BODY_OPTIONS} onChange={(v) => onChange("body", v)} />
      </div>

      <div className="settings-group">
        <Slider label="Pitch" value={settings.pitch} control={PITCH_CONTROL} onChange={(v) => onChange("pitch", v)} hint="Semitones from the body's own speaking pitch" />
        <Slider label="Speaking rate" value={settings.rate} control={RATE_CONTROL} onChange={(v) => onChange("rate", v)} />
      </div>

      <div className="settings-group">
        <h3 className="settings-group__title">Emotion</h3>
        <Segmented
          label="Emotion"
          grid
          value={settings.mood}
          options={MOOD_OPTIONS.map((m) => ({ value: m, label: capitalize(m) }))}
          onChange={(v) => onChange("mood", v)}
        />
        <MoodDetails mood={settings.mood} />
        <Slider
          label="Intensity"
          value={settings.intensity}
          control={INTENSITY_CONTROL}
          disabled={settings.mood === "neutral"}
          onChange={(v) => onChange("intensity", v)}
          hint="0 neutral · 1 as defined · 2 doubled"
        />
      </div>
      </div>

      <div className="settings-col">
      {groups.map((group) => (
        <div className="settings-group" key={group.id}>
          <h3 className="settings-group__title">{group.title}</h3>
          {group.controls.map((control) => (
            <PhysicalRow
              key={control.key}
              control={control}
              value={settings.physical[control.key]}
              onChange={(v) => onPhysicalChange(control.key, v)}
            />
          ))}
        </div>
      ))}
      </div>
      <p className="note">Tick a parameter to override the body's calibrated value. Changes apply on the next Speak.</p>
    </section>
  );
}
