import { useCallback, useState } from "react";
import { DEFAULT_SETTINGS } from "../config/voiceControls";
import type { PhysicalParam, VoiceSettings } from "../types/voice";

export function useVoiceSettings() {
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_SETTINGS);

  const update = useCallback(<K extends keyof VoiceSettings>(key: K, value: VoiceSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  /** `null` returns the parameter to the body's own value. */
  const updatePhysical = useCallback((key: PhysicalParam, value: number | null) => {
    setSettings((prev) => ({ ...prev, physical: { ...prev.physical, [key]: value } }));
  }, []);

  const reset = useCallback(() => setSettings(DEFAULT_SETTINGS), []);

  return { settings, update, updatePhysical, reset, isDefault: settings === DEFAULT_SETTINGS };
}
