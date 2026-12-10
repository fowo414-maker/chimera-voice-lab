/**
 * Arabic numerals → Sino-Korean numerals in Hangul (12 → 십이, 2026 → 이천이십육, 3.5 → 삼 점 오).
 *
 * Only the Sino-Korean reading: whether a number is read natively (하나, 둘: counting objects,
 * hours) depends on the word after it, which this reader does not look at.
 */
const DIGITS = ["영", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
const SMALL = ["", "십", "백", "천"];
const LARGE = ["", "만", "억", "조", "경"];

/** 0 ≤ n < 10^20, an integer given as digits. */
function integer(digits: string): string {
  const s = digits.replace(/^0+(?=\d)/, "");
  if (s === "0") return DIGITS[0];
  let out = "";
  const groups = Math.ceil(s.length / 4);
  for (let g = groups - 1; g >= 0; g--) {
    const end = s.length - g * 4;
    const group = s.slice(Math.max(0, end - 4), end).padStart(4, "0");
    let text = "";
    for (let k = 0; k < 4; k++) {
      const d = +group[k];
      if (d === 0) continue;
      const place = 3 - k;
      // 일 is not said before 십 백 천 (십, not 일십)
      text += (d === 1 && place > 0 ? "" : DIGITS[d]) + SMALL[place];
    }
    if (!text) continue;
    // 만 alone at the start, not 일만 (10000 → 만)
    if (text === "일" && g === 1 && out === "") text = "";
    out += text + LARGE[g];
  }
  return out;
}

/** A number as typed (digits, optional thousands commas and one decimal point) → Hangul. */
export function readNumber(typed: string): string | null {
  const plain = typed.replace(/,(?=\d{3}\b)/g, "");
  const m = /^(\d{1,20})(?:\.(\d+))?$/.exec(plain);
  if (!m) return null;
  const whole = integer(m[1]);
  if (!m[2]) return whole;
  return `${whole} 점 ${[...m[2]].map((d) => DIGITS[+d]).join("")}`;
}
