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
    <div className="flex rounded-full bg-bark p-1 border border-clay/50 text-xs font-bold">
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          onClick={() => setLang(o.lang)}
          aria-pressed={lang === o.lang}
          className={`px-3 py-1 rounded-full ${lang === o.lang ? 'bg-ochre text-ground' : 'text-oat'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
