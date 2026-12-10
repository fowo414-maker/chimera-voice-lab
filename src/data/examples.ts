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
