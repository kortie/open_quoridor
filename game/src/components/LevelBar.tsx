import React, { useEffect, useState } from 'react';
import { levelOf } from '../progress/xp';
import { useProgressStore, type Award } from '../store/progressStore';
import { useT } from '../i18n';

const fmt = (n: number) => n.toLocaleString();

/** Home: level and progress on one line, sized for the short cover screen. */
export const LevelLine: React.FC = () => {
  const t = useT();
  const totalXp = useProgressStore((s) => s.totalXp);
  const { level, into, need } = levelOf(totalXp);
  return (
    <div className="w-full flex items-center gap-3 text-sm" aria-label={`${t.xp.level(level)} · ${fmt(into)} / ${fmt(need)} XP`}>
      <span className="font-num font-bold text-sand whitespace-nowrap">{t.xp.level(level)}</span>
      <div className="flex-1 h-2 rounded-full bg-bark border border-clay/50 overflow-hidden">
        <div className="h-full bg-ochre" style={{ width: `${(100 * into) / need}%` }} />
      </div>
      <span className="font-num tabular-nums text-oat whitespace-nowrap">
        {fmt(into)} / {fmt(need)}
      </span>
    </div>
  );
};

/** Result screen: the XP a win paid, a bar that fills up, and a level-up line. */
export const XpGain: React.FC<{ award: Award }> = ({ award }) => {
  const t = useT();
  const after = levelOf(award.totalXp);
  const before = levelOf(award.totalXp - award.gained);
  const leveled = award.levelAfter > award.levelBefore;
  const startPct = leveled ? 0 : (100 * before.into) / before.need;
  const endPct = (100 * after.into) / after.need;
  const [pct, setPct] = useState(startPct);

  useEffect(() => {
    const id = requestAnimationFrame(() => setPct(endPct));
    return () => cancelAnimationFrame(id);
  }, [endPct]);

  return (
    <div className="w-full flex flex-col items-center gap-1.5">
      {award.gained > 0 && <p className="font-num text-2xl font-bold text-moss">+{fmt(award.gained)} XP</p>}
      {leveled && <p className="font-num font-bold text-ochre">{t.xp.levelUp(award.levelAfter)}</p>}
      <div className="w-full flex items-center gap-2 text-xs text-bark/80">
        <span className="font-num font-bold whitespace-nowrap">{t.xp.level(after.level)}</span>
        <div className="flex-1 h-2 rounded-full bg-bark/20 overflow-hidden">
          <div className="h-full bg-moss transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <p className="text-xs text-bark/70 font-num tabular-nums">{t.xp.toNext(fmt(after.need - after.into))}</p>
      {award.note && <p className="text-xs text-bark/80 font-num">{t.xp[award.note]}</p>}
    </div>
  );
};
