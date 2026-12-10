export const MAX_TEXT_LENGTH = 500;

export interface TextCheck {
  /** Trimmed text to send to the engine. */
  text: string;
  /** Blocks synthesis. */
  error: string | null;
  /** Synthesis can proceed, but part of the input will not be spoken. */
  warning: string | null;
}

/** Any letter that is not in the Latin script (Hangul, Kana, Cyrillic, ...). */
const NON_LATIN_LETTER = /[^\p{Script=Latin}\P{L}]/u;
/** The engine reads English words and numbers; without either it has nothing to say. */
const PRONOUNCEABLE = /[A-Za-z0-9]/;

/**
 * Checks input before it reaches the engine. Verified against the engine:
 * - "" or "안녕하세요" → engine throws "nothing to say"
 * - "Hello 안녕 world" → renders, silently skipping the Hangul
 */
export function checkText(raw: string): TextCheck {
  const text = raw.trim();
  if (text.length === 0) {
    return { text, error: "Type a sentence to synthesize.", warning: null };
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return { text, error: `Text is too long (max ${MAX_TEXT_LENGTH} characters).`, warning: null };
  }
  if (!PRONOUNCEABLE.test(text)) {
    return {
      text,
      error: "Nothing to pronounce. CHIMERA's speech front end reads English text only.",
      warning: null,
    };
  }
  if (NON_LATIN_LETTER.test(text)) {
    return {
      text,
      error: null,
      warning: "Non-English characters (e.g. Korean) are skipped. CHIMERA speaks English only.",
    };
  }
  return { text, error: null, warning: null };
}
