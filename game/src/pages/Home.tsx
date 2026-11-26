import React, { useState, useEffect } from 'react';
import { useGameStore } from '../store/gameStore';
import { useAuthStore } from '../store/authStore';
import { LoginButton } from '../components/LoginButton';
import { initKakaoSDK } from '../services/kakaoAuth';
import { OFFLINE } from '../config';
import { LangToggle } from '../components/LangToggle';
import { useT } from '../i18n';
import { PawnMark } from '../components/Icons';

interface HomeProps {
  onGameStart: () => void;
  onAbout: () => void;
}

const LEVELS = ['Easy', 'Normal', 'Hard', 'VeryHard', 'Expert'] as const;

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
      className={`${OFFLINE ? 'app-screen' : 'min-h-screen'} relative text-sand flex flex-col items-center justify-center px-5 py-6`}
    >
      {/* Top right: user info (web) and the language switch */}
      <div className="absolute top-4 right-4 flex items-center gap-3">
        {user && (
          <div className="flex items-center gap-3 bg-bark border border-clay/50 px-4 py-2 rounded-2xl">
            {user.profileImage && (
              <img src={user.profileImage} alt={user.nickname} className="w-8 h-8 rounded-full" />
            )}
            <span className="text-sm">{user.nickname}</span>
          </div>
        )}
        <LangToggle />
      </div>

      <div className="max-w-md w-full flex flex-col gap-7">
        {/* Title with the two pawns facing each other */}
        <div className="text-center flex flex-col items-center gap-3">
          <div className="flex items-end gap-5">
            <span className="pawn-float"><PawnMark color="#606C38" size={44} /></span>
            <span className="pawn-float" style={{ animationDelay: '1.2s' }}><PawnMark color="#C66B3D" size={44} /></span>
          </div>
          <h1 className="font-display text-7xl tracking-[0.02em] text-sand">Quoridor</h1>
          <div className="w-24 h-px bg-ochre" />
          <p className="text-oat">{t.tagline}</p>
        </div>

        {/* Game rules: web only (the app keeps a single uncluttered screen) */}
        {!OFFLINE && (
          <div className="parchment p-5 space-y-2">
            <h2 className="text-lg font-bold text-moss">{t.rulesTitle}</h2>
            <ul className="space-y-1 text-sm list-disc pl-5">
              {t.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Difficulty Selection */}
        <div className="space-y-3">
          <label className="block text-sm font-bold text-oat">{t.chooseLevel}</label>
          <div className="grid grid-cols-2 gap-3">
            {LEVELS.map((level, i) => (
              <button
                key={level}
                onClick={() => setSelectedLevel(level)}
                aria-pressed={selectedLevel === level}
                className={`py-3 px-4 rounded-2xl font-bold active:scale-95 ${
                  i === LEVELS.length - 1 ? 'col-span-2' : ''
                } ${
                  selectedLevel === level
                    ? 'parchment border-2 border-ochre'
                    : 'bg-bark text-oat border border-clay/40'
                }`}
              >
                {t.levels[level]}
              </button>
            ))}
          </div>
        </div>

        {/* Login Section */}
        {!OFFLINE && !user && (
          <div className="parchment p-5 text-center space-y-4">
            <p>{t.loginPrompt}</p>
            <LoginButton />
          </div>
        )}

        {/* Start Button */}
        <button
          onClick={handleStartGame}
          className="w-full bg-ochre text-ground text-xl font-bold py-4 rounded-2xl shadow-rest active:scale-95"
        >
          {t.start}
        </button>

        <button
          onClick={onAbout}
          className="self-center px-5 py-2 rounded-full text-sm font-bold text-oat underline underline-offset-4 decoration-clay active:scale-95"
        >
          {t.about}
        </button>
      </div>
    </div>
  );
};
