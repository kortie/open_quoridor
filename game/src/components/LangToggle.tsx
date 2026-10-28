import React from 'react';
import { Lang, useLangStore } from '../i18n';

const OPTIONS: { lang: Lang; label: string }[] = [
  { lang: 'ko', label: '한글' },
  { lang: 'en', label: 'Eng' },
];

/** Two-segment 한글 / Eng switch shown at the top right of the screens. */
export const LangToggle: React.FC = () => {
  const { lang, setLang } = useLangStore();
  return (
    <div className="flex rounded-full bg-white/10 p-1 shadow-glow-lilac text-xs font-bold">
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          onClick={() => setLang(o.lang)}
          aria-pressed={lang === o.lang}
          className={`px-3 py-1 rounded-full transition-colors ${
            lang === o.lang ? 'bg-violet-300 text-[#1e1b3a]' : 'text-violet-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
