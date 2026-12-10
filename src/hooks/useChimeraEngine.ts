import { useCallback, useEffect, useState } from "react";
import { ChimeraEngine } from "../engine/chimeraEngine";
import type { EngineStatus } from "../types/voice";

/**
 * Loads one CHIMERA engine for the component's lifetime and frees it on unmount.
 * `retry` disposes nothing extra: it bumps `attempt`, which re-runs the effect.
 */
export function useChimeraEngine() {
  const [engine, setEngine] = useState<ChimeraEngine | null>(null);
  const [status, setStatus] = useState<EngineStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const instance = new ChimeraEngine();
    // In React StrictMode (dev) effects run twice: `active` keeps a stale load from landing.
    let active = true;
    const started = performance.now();

    instance
      .init()
      .then(() => {
        if (!active) return;
        setLoadMs(performance.now() - started);
        setEngine(instance);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });

    return () => {
      active = false;
      instance.dispose(); // terminates the worker and frees the WASM memory
      setEngine(null);
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus("loading");
    setError(null);
    setLoadMs(null);
    setAttempt((n) => n + 1);
  }, []);

  return { engine, status, error, loadMs, retry };
}
