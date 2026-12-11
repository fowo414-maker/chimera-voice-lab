import type { InputLanguage } from "../lang";

/** Example sentences for each input language. */
export const EXAMPLES: Record<InputLanguage, { label: string; text: string }[]> = {
  en: [
    { label: "Harvard", text: "The birch canoe slid on the smooth planks." },
    { label: "Greeting", text: "Hello, and welcome to the CHIMERA voice lab." },
    { label: "Physics", text: "Every sound you hear comes from a simulated throat, not from recordings." },
    { label: "Question", text: "Can you hear how the pitch rises at the end of a question?" },
    { label: "Emphasis", text: "I never said she stole my money." },
    { label: "Weather", text: "It's a bright, cold morning, and the wind is picking up from the north." },
  ],
  ko: [
    { label: "인사", text: "안녕하세요. 만나서 반갑습니다!" },
    { label: "질문", text: "오늘 날씨가 정말 좋지요?" },
    { label: "발음 규칙", text: "국물이 끓는 소리에 신라 학교 친구들이 놀랐습니다." },
    { label: "평음·격음·경음", text: "불, 풀, 뿔. 달, 탈, 딸. 자, 차, 짜." },
    { label: "숫자", text: "2026년 12월 11일입니다." },
    { label: "발성", text: "목소리는 폐에서 나온 공기가 성대를 진동시켜 만들어집니다." },
  ],
  ipa: [
    { label: "hello", text: "/həˈloʊ ˈwɝld/" },
    { label: "안녕하세요", text: "an.njʌŋ.ɦa.se.jo." },
    { label: "pʰ p p˭", text: "pʰul, pul, p˭ul." },
    { label: "vowels", text: "i e ɛ a ɑ ɔ o u ɯ ʌ y ø" },
    { label: "question", text: "ɑɹ ju ˈɹɛdi?" },
  ],
};

/**
 * Songs to start from: lyrics with one syllable per note (~ holds the previous vowel onto the
 * next note) and a melody in chimera-kit's notation (pitch:beats). Traditional tunes and lyrics
 * written for this lab.
 */
export const SONG_EXAMPLES: Record<InputLanguage, { label: string; lyrics: string; melody: string; bpm: number }[]> = {
  en: [
    // "Twinkle, Twinkle, Little Star": traditional tune, Jane Taylor's words (1806)
    { label: "Twinkle", lyrics: "twin-kle twin-kle lit-tle star", melody: "C4 C4 G4 G4 A4 A4 G4:2", bpm: 100 },
    { label: "Scale", lyrics: "do re mi fa so la ti do", melody: "C4 D4 E4 F4 G4 A4 B4 C5:2", bpm: 110 },
    { label: "Hold", lyrics: "hel-lo ~ my friend ~", melody: "E4 G4 A4 G4 E4 D4:2", bpm: 90 },
  ],
  ko: [
    { label: "도레미", lyrics: "도 레 미 파 솔 라 시 도", melody: "C4 D4 E4 F4 G4 A4 B4 C5:2", bpm: 110 },
    { label: "안녕", lyrics: "안녕하세요 ~ 반갑습니다", melody: "E4 G4 A4 G4 E4 D4:2 C4 D4 E4 G4 C4:2", bpm: 96 },
    { label: "별", lyrics: "밤하늘에 별이 떠", melody: "C4 C4 G4 G4 A4 A4 G4:2", bpm: 100 },
  ],
  ipa: [
    { label: "la la", lyrics: "la la la ˈlaɪ ~ lo", melody: "C4 E4 G4 A4 G4 E4:2", bpm: 100 },
    { label: "vowels", lyrics: "a e i o u", melody: "G4 A4 B4 C5:0.5 D5:2", bpm: 90 },
  ],
};
