import type { LabMode } from "../hooks/useChimera";
import type { EngineStatus } from "../types/voice";
import { Segmented } from "./controls/Segmented";

const MODES: { value: LabMode; label: string; hint: string }[] = [
  { value: "speech", label: "Speech Mode", hint: "Type a sentence; the tract follows the audio" },
  { value: "manual", label: "Manual Mode", hint: "Shape the tract yourself with the live engine" },
];

const STATUS_TEXT: Record<EngineStatus, string> = {
  loading: "Engine loading",
  ready: "Engine ready",
  error: "Engine error",
};

interface HeaderProps {
  status: EngineStatus;
  mode: LabMode;
  onModeChange: (mode: LabMode) => void;
}

export function Header({ status, mode, onModeChange }: HeaderProps) {
  return (
    <header className="header">
      <div className="header__brand">
        <svg className="header__logo" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M3 16h5l3-8 4 16 4-12 3 8 2-4h5" />
        </svg>
        <div>
          <h1 className="header__title">
            Chimera <span>Voice Lab</span>
          </h1>
          <p className="header__subtitle">Physical-model speech synthesis, running in your browser</p>
        </div>
      </div>
      <div className="header__mode">
        <Segmented label="Mode" value={mode} options={MODES} onChange={onModeChange} />
      </div>
      <div className="header__meta">
        <span className={`badge badge--${status}`} role="status">
          <span className="badge__dot" aria-hidden="true" />
          {STATUS_TEXT[status]}
        </span>
        <a className="header__link" href="https://github.com/fowo414-maker/chimera-voice-lab" target="_blank" rel="noreferrer" title="Source code of this site">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
          </svg>
          GitHub
        </a>
      </div>
    </header>
  );
}
