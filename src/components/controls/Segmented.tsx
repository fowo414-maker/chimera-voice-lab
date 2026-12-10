interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  /** Wrap into a grid instead of one row (for many options). */
  grid?: boolean;
}

/** A radio group styled as joined buttons. */
export function Segmented<T extends string>({ label, value, options, onChange, grid }: SegmentedProps<T>) {
  return (
    <div className={`segmented${grid ? " segmented--grid" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          title={option.hint}
          className={`segmented__item${option.value === value ? " is-active" : ""}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
