import React, { useState, useEffect } from 'react';
import { useGameStore } from '../store/gameStore';
import { useAuthStore } from '../store/authStore';
import { LoginButton } from '../components/LoginButton';
import { initKakaoSDK } from '../services/kakaoAuth';
import { OFFLINE } from '../config';
import { LangToggle } from '../components/LangToggle';
import { useT } from '../i18n';

interface HomeProps {
  onGameStart: () => void;
  onAbout: () => void;
}

const LEVELS = [
  { level: 'Easy', emoji: '🌱', glow: 'shadow-glow-mint', ring: 'ring-teal-300' },
  { level: 'Normal', emoji: '🍀', glow: 'shadow-glow-sky', ring: 'ring-sky-300' },
  { level: 'Hard', emoji: '🔥', glow: 'shadow-glow-lemon', ring: 'ring-amber-200' },
  { level: 'VeryHard', emoji: '⚡', glow: 'shadow-glow-pink', ring: 'ring-pink-300' },
  { level: 'Expert', emoji: '👑', glow: 'shadow-glow-lilac', ring: 'ring-violet-300' },
] as const;

export const Home: React.FC<HomeProps> = ({ onGameStart, onAbout }) => {
  const t = useT();
  const startGame = useGameStore((state) => state.startGame);
  const user = useAuthStore((state) => state.user);
  const [selectedLevel, setSelectedLevel] = useState<string>('Normal');

  useEffect(() => {
    if (!OFFLINE) initKakaoSDK();
  }, []);

  const handleStartGame = () => {
    startGame(selectedLevel);
    onGameStart();
  };

  return (
    <div
      className={`${OFFLINE ? 'app-screen' : 'min-h-screen'} relative text-white flex flex-col items-center justify-center px-5 py-6`}
    >
      {/* Top right: user info (web) and the language switch */}
      <div className="absolute top-4 right-4 flex items-center gap-3">
        {user && (
          <div className="flex items-center gap-3 bg-white/10 px-4 py-2 rounded-2xl shadow-glow-lilac">
            {user.profileImage && (
              <img src={user.profileImage} alt={user.nickname} className="w-8 h-8 rounded-full" />
            )}
            <span className="text-sm">{user.nickname}</span>
          </div>
        )}
        <LangToggle />
      </div>

      <div className="max-w-md w-full flex flex-col gap-7">
        {/* Logo with the two pawns */}
        <div className="text-center flex flex-col items-center gap-3">
          <div className="flex gap-4">
            <span className="w-12 h-12 rounded-full bg-teal-300 shadow-glow-mint pawn-float flex items-center justify-center text-2xl">😊</span>
            <span className="w-12 h-12 rounded-full bg-pink-300 shadow-glow-pink pawn-float flex items-center justify-center text-2xl" style={{ animationDelay: '0.6s' }}>😼</span>
          </div>
          <h1 className="text-5xl font-extrabold tracking-wide text-violet-100 glow-text-lilac">QUORIDOR</h1>
          <p className="text-violet-200/80">{t.tagline}</p>
        </div>

        {/* Game rules: web only (the app keeps a single uncluttered screen) */}
        {!OFFLINE && (
          <div className="bg-white/5 rounded-3xl p-5 space-y-2 shadow-glow-lilac">
            <h2 className="text-lg font-bold text-teal-200">{t.rulesTitle}</h2>
            <ul className="space-y-1 text-sm text-violet-100/90">
              {t.rules.map((rule) => (
                <li key={rule}>✓ {rule}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Difficulty Selection */}
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-violet-200">{t.chooseLevel}</label>
          <div className="grid grid-cols-2 gap-3">
            {LEVELS.map(({ level, emoji, glow, ring }, i) => (
              <button
                key={level}
                onClick={() => setSelectedLevel(level)}
                className={`py-3 px-4 rounded-2xl font-bold transition-all active:scale-95 ${
                  i === LEVELS.length - 1 ? 'col-span-2' : ''
                } ${
                  selectedLevel === level
                    ? `bg-white/20 text-white ring-2 ${ring} ${glow} scale-[1.03]`
                    : 'bg-white/5 text-violet-200'
                }`}
              >
                <span className="mr-1.5">{emoji}</span>
                {t.levels[level]}
              </button>
            ))}
          </div>
        </div>

        {/* Login Section */}
        {!OFFLINE && !user && (
          <div className="bg-white/5 rounded-3xl p-5 text-center space-y-4 shadow-glow-sky">
            <p className="text-violet-200">{t.loginPrompt}</p>
            <LoginButton />
          </div>
        )}

        {/* Start Button */}
        <button
          onClick={handleStartGame}
          className="w-full bg-gradient-to-r from-teal-300 via-sky-300 to-pink-300 text-[#1e1b3a] text-lg font-extrabold py-4 rounded-3xl shadow-glow-mint transition-transform hover:scale-[1.02] active:scale-95"
        >
          {t.start}
        </button>

        <button
          onClick={onAbout}
          className="self-center px-5 py-2 rounded-full bg-white/10 text-sm font-semibold text-violet-200 shadow-glow-lilac active:scale-95 transition-transform"
        >
          ⓘ {t.about}
        </button>
      </div>
    </div>
  );
};
