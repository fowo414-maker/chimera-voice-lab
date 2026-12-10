import { type CSSProperties, type ReactNode, useId } from "react";
import type { RangeControl } from "../../config/voiceControls";

interface SliderProps {
  label: string;
  value: number;
  control: RangeControl;
  onChange: (value: number) => void;
  hint?: string;
  disabled?: boolean;
  /** Shown instead of the formatted value (e.g. "body default"). */
  valueText?: string;
  /** Rendered before the label (e.g. an override checkbox). */
  leading?: ReactNode;
}

export function Slider({ label, value, control, onChange, hint, disabled, valueText, leading }: SliderProps) {
  const id = useId();
  return (
    <div className={`slider${disabled ? " is-disabled" : ""}`}>
      <div className="slider__head">
        {leading}
        <label htmlFor={id} className="slider__label">
          {label}
        </label>
        <output htmlFor={id} className="slider__value">
          {valueText ?? control.format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={control.min}
        max={control.max}
        step={control.step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${((value - control.min) / (control.max - control.min)) * 100}%` } as CSSProperties}
      />
      {hint && <p className="slider__hint">{hint}</p>}
    </div>
  );
}
