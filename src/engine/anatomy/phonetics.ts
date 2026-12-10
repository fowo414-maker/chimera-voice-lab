/**
 * Articulatory description of the IPA phones CHIMERA's English planner produces.
 *
 * The inventory was collected from the engine itself (`voice.plan()` over pangrams and minimal
 * pairs): _ a b d dʒ e f g h i j k l m n o p s t tʃ u v w z æ ð ŋ ɑ ɔ ə ɛ ɝ ɪ ɫ ɹ ɾ ʃ ʊ ʌ ʒ θ.
 * The descriptions are standard phonetics (IPA chart, General American values), i.e. what each
 * phone *targets*; how the simulated tract actually moves is what the visualization shows.
 * Voicing here is the phone's phonological category; the airway itself shows the real state.
 */

export type Manner =
  | "plosive" | "nasal" | "fricative" | "affricate" | "approximant" | "lateral approximant" | "tap"
  | "vowel" | "silence";

export interface PhoneInfo {
  ipa: string;
  /** Short name, e.g. "voiceless alveolar plosive" or "close front unrounded vowel". */
  name: string;
  manner: Manner;
  /** Place of articulation (consonants) or tongue position (vowels). */
  place: string;
  voiced: boolean;
  /** Air leaves through the nose (velum lowered). */
  nasal: boolean;
  /** One-line hint of what the articulators do. */
  gesture: string;
  example: string;
}

type Row = [ipa: string, manner: Manner, place: string, voiced: boolean, gesture: string, example: string];

const ROWS: Row[] = [
  ["_", "silence", "—", false, "Pause: the glottis opens and no sound is made.", ""],
  // plosives
  ["p", "plosive", "bilabial", false, "Both lips close, pressure builds behind them, then releases.", "pin"],
  ["b", "plosive", "bilabial", true, "Both lips close while the vocal folds keep vibrating.", "bin"],
  ["t", "plosive", "alveolar", false, "Tongue tip seals against the ridge behind the upper teeth.", "tin"],
  ["d", "plosive", "alveolar", true, "Tongue tip seals on the alveolar ridge, voiced.", "din"],
  ["k", "plosive", "velar", false, "Back of the tongue seals against the soft palate.", "kin"],
  ["g", "plosive", "velar", true, "Back of the tongue seals against the soft palate, voiced.", "go"],
  ["ɾ", "tap", "alveolar", true, "Tongue tip flicks the alveolar ridge once (American 'water').", "water"],
  // nasals
  ["m", "nasal", "bilabial", true, "Lips closed, velum lowered: sound leaves through the nose.", "map"],
  ["n", "nasal", "alveolar", true, "Tongue tip closes the mouth, velum lowered: nasal airflow.", "nap"],
  ["ŋ", "nasal", "velar", true, "Tongue back closes the mouth, velum lowered: nasal airflow.", "sing"],
  // fricatives
  ["f", "fricative", "labiodental", false, "Lower lip near the upper teeth: turbulent airflow.", "fan"],
  ["v", "fricative", "labiodental", true, "Lower lip near the upper teeth, voiced.", "van"],
  ["θ", "fricative", "dental", false, "Tongue tip near the upper teeth.", "thin"],
  ["ð", "fricative", "dental", true, "Tongue tip near the upper teeth, voiced.", "this"],
  ["s", "fricative", "alveolar", false, "Narrow groove at the alveolar ridge: a jet hits the teeth.", "sip"],
  ["z", "fricative", "alveolar", true, "Alveolar groove, voiced.", "zip"],
  ["ʃ", "fricative", "postalveolar", false, "Tongue blade behind the ridge, lips slightly rounded.", "ship"],
  ["ʒ", "fricative", "postalveolar", true, "Postalveolar, voiced.", "measure"],
  ["h", "fricative", "glottal", false, "Open glottis: turbulence at the vocal folds.", "hat"],
  // affricates
  ["tʃ", "affricate", "postalveolar", false, "A stop released into a ʃ-like fricative.", "chin"],
  ["dʒ", "affricate", "postalveolar", true, "A voiced stop released into a ʒ-like fricative.", "gin"],
  // approximants
  ["w", "approximant", "labial-velar", true, "Lips rounded and tongue back raised, without closure.", "wet"],
  ["j", "approximant", "palatal", true, "Tongue front raised toward the hard palate.", "yes"],
  ["ɹ", "approximant", "postalveolar", true, "Tongue bunched or tip raised; lips slightly rounded.", "red"],
  ["l", "lateral approximant", "alveolar", true, "Tip on the ridge; air flows past the sides of the tongue.", "let"],
  ["ɫ", "lateral approximant", "velarized alveolar", true, "'Dark' l: tip on the ridge, tongue back raised.", "feel"],
  // vowels: place = height + backness + rounding
  ["i", "vowel", "close front unrounded", true, "Tongue high and front, lips spread.", "fleece"],
  ["ɪ", "vowel", "near-close front unrounded", true, "Tongue high-ish and front, lax.", "kit"],
  ["e", "vowel", "close-mid front unrounded", true, "Tongue mid-high and front.", "face"],
  ["ɛ", "vowel", "open-mid front unrounded", true, "Tongue mid-low and front.", "dress"],
  ["æ", "vowel", "near-open front unrounded", true, "Tongue low and front, jaw open.", "trap"],
  ["a", "vowel", "open front unrounded", true, "Tongue low, jaw wide open.", "price (start)"],
  ["ɑ", "vowel", "open back unrounded", true, "Tongue low and back, jaw open.", "father"],
  ["ɔ", "vowel", "open-mid back rounded", true, "Tongue low-mid and back, lips rounded.", "thought"],
  ["o", "vowel", "close-mid back rounded", true, "Tongue mid-high and back, lips rounded.", "goat"],
  ["ʊ", "vowel", "near-close back rounded", true, "Tongue high-ish and back, lax rounding.", "foot"],
  ["u", "vowel", "close back rounded", true, "Tongue high and back, lips rounded and protruded.", "goose"],
  ["ʌ", "vowel", "open-mid back unrounded", true, "Tongue mid-low and central-back.", "strut"],
  ["ə", "vowel", "mid central (schwa)", true, "Tongue near its rest position.", "about"],
  ["ɝ", "vowel", "mid central rhotic", true, "Schwa with the tongue bunched as for ɹ.", "nurse"],
];

const TABLE = new Map<string, PhoneInfo>(
  ROWS.map(([ipa, manner, place, voiced, gesture, example]) => [
    ipa,
    {
      ipa,
      manner,
      place,
      voiced,
      nasal: manner === "nasal",
      gesture,
      example,
      name:
        manner === "silence"
          ? "silence"
          : manner === "vowel"
            ? `${place} vowel`
            : `${voiced ? "voiced" : "voiceless"} ${place} ${manner}`,
    },
  ]),
);

/** The phone's description, or a neutral fallback for a sound not in the table. */
export function phoneInfo(ipa: string): PhoneInfo {
  return (
    TABLE.get(ipa) ?? {
      ipa,
      name: "unlisted sound",
      manner: "approximant",
      place: "—",
      voiced: true,
      nasal: false,
      gesture: "Not in this table; the tract view still shows the engine's real shape.",
      example: "",
    }
  );
}

export const isVowel = (ipa: string) => phoneInfo(ipa).manner === "vowel";
