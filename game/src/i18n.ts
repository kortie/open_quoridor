import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Lang = 'ko' | 'en';

const ko = {
  tagline: '벽을 세워 AI보다 먼저 도착하세요!',
  rulesTitle: '게임 규칙',
  rules: [
    '목표: 먼저 상대방 쪽 끝에 도달하기',
    '매턴마다 이동 또는 벽 배치 중 선택',
    '각 플레이어는 벽 10개 보유',
    '상대를 완전히 막을 수 없음',
  ],
  chooseLevel: '난이도 선택',
  levels: { Easy: '쉬움', Normal: '보통', Hard: '어려움', VeryHard: '매우 어려움', Expert: '전문가' } as Record<string, string>,
  loginPrompt: '로그인하여 기록을 저장하세요!',
  start: '게임 시작 ✨',
  about: 'About',

  goHome: '홈으로',
  gameOver: '게임 종료',
  myTurn: '내 차례',
  aiThinking: 'AI가 생각 중…',
  me: '나',
  walls: '벽',
  howTo: '탭하거나 말을 끌어서 이동 · 칸 가장자리를 끌어서 벽 놓기',
  goBack: '↩ 이전으로',
  resign: '🏳 포기',
  resignConfirm: '정말 포기할까요?',
  keepPlaying: '계속하기',
  resignYes: '포기하기',
  won: '승리!',
  lost: '패배',
  home: '🏠 홈',
  playAgain: '다시 하기',

  back: '← 돌아가기',
  developer: '개발자',
  contact: '문의',
  coffeeTitle: '개발자에게 커피 한 잔 ☕',
  coffeeBody: '게임이 마음에 드셨다면 커피 한 잔 값으로 응원해 주세요.',
  coffeeButton: '커피 사주기',
  coffeeThanks: '고마워요! 덕분에 힘이 나요 💖',
  coffeePending: '결제가 처리 중이에요. 완료되면 반영돼요.',
  coffeeCancelled: '결제가 취소되었어요.',
  coffeeFailed: '결제를 진행할 수 없어요. 잠시 후 다시 시도해 주세요.',
  coffeeUnavailable: '커피 후원은 Play 스토어에서 설치한 앱에서만 가능해요.',
  licenses: '오픈소스 라이선스',
  version: '버전',

  nav: { home: '홈', leaderboard: '🏆 리더보드', profile: '👤 프로필' },
};

const en: typeof ko = {
  tagline: 'Build walls and reach the far side before the AI!',
  rulesTitle: 'Rules',
  rules: [
    'Goal: be the first to reach the opposite side',
    'Each turn, move your pawn or place a wall',
    'Each player has 10 walls',
    'You may never block a player completely',
  ],
  chooseLevel: 'Difficulty',
  levels: { Easy: 'Easy', Normal: 'Normal', Hard: 'Hard', VeryHard: 'Very Hard', Expert: 'Expert' },
  loginPrompt: 'Log in to save your records!',
  start: 'Start Game ✨',
  about: 'About',

  goHome: 'Home',
  gameOver: 'Game over',
  myTurn: 'Your turn',
  aiThinking: 'AI is thinking…',
  me: 'Me',
  walls: 'Walls',
  howTo: 'Tap or drag your pawn to move · Drag from a cell edge to place a wall',
  goBack: '↩ Undo',
  resign: '🏳 Resign',
  resignConfirm: 'Really resign?',
  keepPlaying: 'Keep playing',
  resignYes: 'Resign',
  won: 'You win!',
  lost: 'You lose',
  home: '🏠 Home',
  playAgain: 'Play again',

  back: '← Back',
  developer: 'Developer',
  contact: 'Contact',
  coffeeTitle: 'Buy the developer a coffee ☕',
  coffeeBody: 'If you enjoy the game, you can cheer us on with the price of a coffee.',
  coffeeButton: 'Buy a coffee',
  coffeeThanks: 'Thank you! That really keeps us going 💖',
  coffeePending: 'Your payment is being processed.',
  coffeeCancelled: 'The purchase was cancelled.',
  coffeeFailed: 'The purchase could not be completed. Please try again later.',
  coffeeUnavailable: 'Coffee donations are only available in the app installed from the Play Store.',
  licenses: 'Open source licenses',
  version: 'Version',

  nav: { home: 'Home', leaderboard: '🏆 Leaderboard', profile: '👤 Profile' },
};

const STRINGS: Record<Lang, typeof ko> = { ko, en };

interface LangState {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const initialLang: Lang = typeof navigator !== 'undefined' && navigator.language?.startsWith('ko') ? 'ko' : 'en';

/** The chosen UI language, remembered on the device. Defaults to the system language. */
export const useLangStore = create<LangState>()(
  persist(
    (set) => ({
      lang: initialLang,
      setLang: (lang) => set({ lang }),
    }),
    { name: 'lang' }
  )
);

/** Strings for the current language. */
export const useT = () => STRINGS[useLangStore((s) => s.lang)];
