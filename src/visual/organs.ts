/** The structures the tract view distinguishes: colour, name and role (for labels and tooltips). */
export type OrganId =
  | "tongue" | "lips" | "jaw" | "teeth" | "hardPalate" | "velum" | "nasalCavity" | "oralCavity"
  | "pharynx" | "larynx" | "vocalFolds" | "trachea";

export interface Organ {
  id: OrganId;
  name: string;
  color: string;
  role: string;
  /** Where its shape comes from (shown in the tooltip). */
  source: string;
}

/**
 * One hue per structure at similar lightness, so none dominates on the dark background; air
 * spaces (cavities) are drawn as translucent fills, tissue as fills with a brighter outline.
 */
export const ORGANS: Record<OrganId, Organ> = {
  tongue: {
    id: "tongue", name: "Tongue", color: "#f0768b",
    role: "The main shaper of vowels: its body moves high/low and front/back; the tip and blade form t, d, s, l, n.",
    source: "Engine geometry (tongue body, tip and root articulators)",
  },
  lips: {
    id: "lips", name: "Lips", color: "#f6a25e",
    role: "Close for p, b, m; round and protrude for u, o, w (lengthening the tract lowers the formants).",
    source: "Engine geometry (lip aperture, protrusion, labiodental)",
  },
  jaw: {
    id: "jaw", name: "Jaw (mandible)", color: "#d9c79e",
    role: "Opens the mouth: carries the lower teeth, lower lip and tongue floor. Open vowels (a) lower it.",
    source: "Engine geometry (jaw rotation about the condyle)",
  },
  teeth: {
    id: "teeth", name: "Teeth", color: "#f3efe2",
    role: "Obstacle for the air jet in s, z, ʃ; the lower lip meets the upper teeth in f and v.",
    source: "Engine geometry (upper fixed, lower carried by the jaw)",
  },
  hardPalate: {
    id: "hardPalate", name: "Hard palate", color: "#8da2c8",
    role: "The bony roof of the mouth: the tongue presses against it for j, i, ʃ.",
    source: "Engine geometry (fixed roof contour)",
  },
  velum: {
    id: "velum", name: "Soft palate (velum)", color: "#c98be6",
    role: "A valve to the nose: raised, it seals the nasal cavity; lowered, it lets air out through the nose (m, n, ŋ).",
    source: "Engine geometry (velum articulator → port area)",
  },
  nasalCavity: {
    id: "nasalCavity", name: "Nasal cavity", color: "#7d8cf0",
    role: "A side resonator coupled through the velum port: adds the antiresonances that make sounds nasal.",
    source: "Engine geometry (fixed nasal airway) + the engine's nose sections",
  },
  oralCavity: {
    id: "oralCavity", name: "Oral cavity", color: "#2ec4b6",
    role: "The front resonator: its size and the constriction location set the second formant (F2).",
    source: "Engine geometry: the measured airway between tongue and roof",
  },
  pharynx: {
    id: "pharynx", name: "Pharynx", color: "#4ea6e6",
    role: "The throat tube behind the tongue: the tongue root narrows it for a, ɑ and widens it for i.",
    source: "Engine geometry: the measured airway behind the tongue",
  },
  larynx: {
    id: "larynx", name: "Larynx", color: "#9fd05a",
    role: "The voice box: cartilages that hold the vocal folds; the epiglottis sits above it. Raised or lowered, it shortens or lengthens the tract.",
    source: "Engine geometry (larynx height, epiglottis); cartilage outlines from Chimera's profile",
  },
  vocalFolds: {
    id: "vocalFolds", name: "Vocal folds", color: "#ffd166",
    role: "Vibrate in the airflow from the lungs to make voiced sound; apart for voiceless sounds and breathing.",
    source: "Manual: the engine's glottal area. Speech: schematic (the utterance API does not report the glottis)",
  },
  trachea: {
    id: "trachea", name: "Trachea", color: "#8796a8",
    role: "The windpipe: carries air from the lungs up to the larynx.",
    source: "Chimera's profile drawing (not part of the acoustic model)",
  },
};

export const ORGAN_ORDER: OrganId[] = [
  "tongue", "lips", "jaw", "teeth", "hardPalate", "velum", "nasalCavity", "oralCavity", "pharynx",
  "larynx", "vocalFolds", "trachea",
];
