import React, { useState } from 'react';
// package.json keeps semver (1.0.0); the app shows it like versionName in build.gradle (1.0).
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
  { name: 'IM Fell English / IM Fell English SC', license: 'OFL-1.1', notice: 'Copyright (c) 2010 Igino Marini' },
  { name: 'Nanum Myeongjo', license: 'OFL-1.1', notice: 'Copyright © 2010 NHN Corporation. Font designed by FONTRIX.' },
];

const MIT_TEXT =
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.';

const APACHE_TEXT =
  'Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.';

const OFL_TEXT =
  'These fonts are licensed under the SIL Open Font License, Version 1.1 (https://openfontlicense.org). They may be used, studied, modified and redistributed freely as long as they are not sold by themselves. The fonts are provided "as is", without warranty of any kind.';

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
    <div className={`${OFFLINE ? 'app-screen' : 'min-h-screen'} text-sand flex flex-col px-5 pt-4 pb-6 gap-4`}>
      <header className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="px-4 py-2 rounded-2xl bg-bark border border-clay/50 text-sm font-bold text-oat active:scale-95"
        >
          {t.back}
        </button>
        <LangToggle />
      </header>

      <div className="max-w-md w-full mx-auto flex-1 min-h-0 flex flex-col gap-4">
        <div className="text-center flex flex-col items-center gap-1">
          <h1 className="font-display text-5xl tracking-[0.02em] text-sand">Quoridor</h1>
          <div className="w-16 h-px bg-ochre" />
          <p className="text-xs text-oat/80 mt-1">
            {t.version} <span className="font-num">{version.replace(/\.0$/, "")}</span>
          </p>
        </div>

        {/* Developer and contact */}
        <div className="parchment p-4 text-sm space-y-1.5">
          <div className="flex justify-between">
            <span className="text-bark/70">{t.developer}</span>
            <span className="font-bold">{DEVELOPER}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-bark/70">{t.contact}</span>
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-bold text-terracotta underline underline-offset-2">
              {CONTACT_EMAIL}
            </a>
          </div>
        </div>

        {/* Coffee donation (Google Play in-app product "coffee") */}
        <div className="parchment p-4 text-center space-y-3">
          <p className="font-bold text-terracotta">{t.coffeeTitle}</p>
          <p className="text-xs text-bark/80">{t.coffeeBody}</p>
          <button
            onClick={handleCoffee}
            disabled={buying}
            className="w-full py-3 rounded-2xl font-bold bg-ochre text-ground shadow-rest active:scale-95 disabled:opacity-50"
          >
            {t.coffeeButton}
          </button>
          {message && <p className="text-xs text-bark">{message}</p>}
        </div>

        {/* Licenses: the only part of the screen that scrolls */}
        <div className="flex-1 min-h-0 flex flex-col bg-bark border border-clay/40 rounded-[20px] p-4">
          <p className="font-bold text-oat text-sm mb-2">{t.licenses}</p>
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 text-[11px] leading-relaxed text-sand/80 select-text">
            <p>© {new Date().getFullYear()} {DEVELOPER}. All rights reserved.</p>
            <ul className="space-y-1.5">
              {LICENSES.map((l) => (
                <li key={l.name}>
                  <span className="font-bold text-sand">{l.name}</span> · {l.license}
                  <br />
                  {l.notice}
                </li>
              ))}
            </ul>
            <p className="font-bold text-sand">MIT License</p>
            <p>{MIT_TEXT}</p>
            <p className="font-bold text-sand">Apache License 2.0</p>
            <p>{APACHE_TEXT}</p>
            <p className="font-bold text-sand">SIL Open Font License 1.1</p>
            <p>{OFL_TEXT}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
