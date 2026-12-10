import type { BodySpec, WorkerStreamOptions } from "chimera-kit";
import type { PhysicalParam, VoiceSettings } from "../types/voice";
import type { InputLanguage } from "../lang";
import type { SynthRequest } from "./chimera.worker";

/**
 * The single place where UI settings become chimera-kit options.
 *
 * - body preset + pitch + physical overrides → `body: BodySpec`
 *   (verified: BodySpec {female: 1} renders sample-identical to the "female" preset)
 * - rate → `rate`
 * - mood + intensity → `delivery` + `intensity` (a worker takes a delivery as data,
 *   because a `style` function cannot be posted to a Worker)
 */
export function toBodySpec(settings: VoiceSettings): BodySpec {
  const spec: BodySpec = {
    female: settings.body === "female" ? 1 : 0,
    child: settings.body === "child" ? 1 : 0,
  };
  if (settings.pitch !== 0) spec.pitch = settings.pitch;

  for (const [key, value] of Object.entries(settings.physical) as [PhysicalParam, number | null][]) {
    // null → leave the field out so the engine keeps the body's calibrated value.
    if (value !== null) spec[key] = value;
  }
  return spec;
}

export function toRenderOptions(settings: VoiceSettings): WorkerStreamOptions {
  const options: WorkerStreamOptions = {
    body: toBodySpec(settings),
    rate: settings.rate,
  };
  if (settings.mood !== "neutral" && settings.intensity > 0) {
    options.delivery = settings.mood;
    options.intensity = settings.intensity;
  }
  return options;
}

/**
 * CHIMERA renders deterministically: the same text and options always give the same samples.
 * So (text, options) identifies a rendering, and an equal key can reuse the previous audio.
 */
export function renderKey(text: string, settings: VoiceSettings, lang: InputLanguage = "en"): string {
  const options = toRenderOptions(settings);
  return JSON.stringify(lang === "en" ? [text.trim(), options] : [lang, text.trim(), options]);
}

/** The options our own engine worker takes (chimera.worker.ts): the same data, posted as-is. */
export function toSynthRequest(settings: VoiceSettings): SynthRequest {
  const { delivery, intensity } = toRenderOptions(settings);
  return { body: toBodySpec(settings), rate: settings.rate, delivery: delivery as SynthRequest["delivery"], intensity };
}
