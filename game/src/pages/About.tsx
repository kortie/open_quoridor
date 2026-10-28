import React, { useState } from 'react';
import { version } from '../../package.json';
import { LangToggle } from '../components/LangToggle';
import { useT } from '../i18n';
import { OFFLINE } from '../config';
import { buyCoffee, canDonate } from '../services/billing';

const DEVELOPER = 'juanstudio';
const CONTACT_EMAIL = 'kortie00@gmail.com';

/** Third-party code shipped in the app, with the notices their licenses require. */
const LICENSES = [
  { name: 'React / React DOM / Scheduler', license: 'MIT', notice: 'Copyright (c) Facebook, Inc. and its affiliates.' },
  { name: 'Zustand', license: 'MIT', notice: 'Copyright (c) 2019 Paul Henschel' },
  { name: 'Axios', license: 'MIT', notice: 'Copyright (c) 2014-present Matt Zabriskie & Collaborators' },
  { name: 'Capacitor', license: 'MIT', notice: 'Copyright (c) 2017-present Drifty Co.' },
  { name: 'AndroidX', license: 'Apache-2.0', notice: 'Copyright (c) The Android Open Source Project' },
  { name: 'Google Play Billing Library', license: 'Android SDK License', notice: 'Copyright (c) Google LLC' },
];

const MIT_TEXT =
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.';

const APACHE_TEXT =
  'Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.';

interface AboutProps {
  onBack: () => void;
}

export const About: React.FC<AboutProps> = ({ onBack }) => {
  const t = useT();
  const [buying, setBuying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleCoffee = async () => {
    if (!canDonate()) {
      setMessage(t.coffeeUnavailable);
      return;
    }
    setBuying(true);
    setMessage(null);
    try {
      const status = await buyCoffee();
      setMessage(status === 'purchased' ? t.coffeeThanks : status === 'pending' ? t.coffeePending : t.coffeeCancelled);
    } catch (error) {
      console.error('Coffee purchase failed:', error);
      // "unavailable": Play has no billing for this install (sideloaded, or product not live).
      setMessage((error as { code?: string }).code === 'unavailable' ? t.coffeeUnavailable : t.coffeeFailed);
    } finally {
      setBuying(false);
    }
  };

  return (
    <div className={`${OFFLINE ? 'app-screen' : 'min-h-screen'} text-white flex flex-col px-5 pt-4 pb-6 gap-4`}>
      <header className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="px-4 py-2 rounded-2xl bg-white/10 text-sm font-bold text-violet-100 shadow-glow-lilac active:scale-95 transition-transform"
        >
          {t.back}
        </button>
        <LangToggle />
      </header>

      <div className="max-w-md w-full mx-auto flex-1 min-h-0 flex flex-col gap-4">
        <div className="text-center">
          <h1 className="text-3xl font-extrabold tracking-wide text-violet-100 glow-text-lilac">QUORIDOR</h1>
          <p className="text-xs text-violet-200/70 mt-1">
            {t.version} {version}
          </p>
        </div>

        {/* Developer and contact */}
        <div className="bg-white/5 rounded-3xl p-4 shadow-glow-sky text-sm space-y-1.5">
          <div className="flex justify-between">
            <span className="text-violet-200/80">{t.developer}</span>
            <span className="font-bold text-sky-100">{DEVELOPER}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-violet-200/80">{t.contact}</span>
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-bold text-sky-100 underline underline-offset-2">
              {CONTACT_EMAIL}
            </a>
          </div>
        </div>

        {/* Coffee donation (Google Play in-app product "coffee") */}
        <div className="bg-white/5 rounded-3xl p-4 shadow-glow-lemon text-center space-y-3">
          <p className="font-bold text-amber-100">{t.coffeeTitle}</p>
          <p className="text-xs text-violet-200/80">{t.coffeeBody}</p>
          <button
            onClick={handleCoffee}
            disabled={buying}
            className="w-full py-3 rounded-2xl font-extrabold bg-amber-200 text-[#1e1b3a] shadow-glow-lemon active:scale-95 transition-transform disabled:opacity-50"
          >
            ☕ {t.coffeeButton}
          </button>
          {message && <p className="text-xs text-amber-100">{message}</p>}
        </div>

        {/* Licenses: the only part of the screen that scrolls */}
        <div className="flex-1 min-h-0 flex flex-col bg-white/5 rounded-3xl p-4 shadow-glow-lilac">
          <p className="font-bold text-teal-200 text-sm mb-2">{t.licenses}</p>
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 text-[11px] leading-relaxed text-violet-100/80 select-text">
            <p>© {new Date().getFullYear()} {DEVELOPER}. All rights reserved.</p>
            <ul className="space-y-1.5">
              {LICENSES.map((l) => (
                <li key={l.name}>
                  <span className="font-bold text-violet-100">{l.name}</span> · {l.license}
                  <br />
                  {l.notice}
                </li>
              ))}
            </ul>
            <p className="font-bold text-violet-100">MIT License</p>
            <p>{MIT_TEXT}</p>
            <p className="font-bold text-violet-100">Apache License 2.0</p>
            <p>{APACHE_TEXT}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
