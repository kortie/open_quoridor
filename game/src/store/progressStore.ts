import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { XP_PER_WIN, levelOf, type XpKind } from '../progress/xp';

/** Why a win gave less than the full XP. */
export type XpNote = 'undo' | 'short' | null;

export interface Award {
  gained: number;
  levelBefore: number;
  levelAfter: number;
  /** Total XP after the award, for the progress bar on the result screen. */
  totalXp: number;
  note: XpNote;
}

type Wins = Record<XpKind, number>;

interface ProgressState {
  version: 1;
  totalXp: number;
  wins: Wins;
  /** Ids of recent awards, so that one game never pays twice. */
  awardIds: string[];
  /**
   * Records a win. `factor` scales the XP (0.5 after undo, 0 for a too-short game).
   * Returns null when this game was already paid.
   */
  award: (kind: XpKind, awardId: string, factor?: number, note?: XpNote) => Award | null;
}

const NO_WINS: Wins = { Easy: 0, Normal: 0, Hard: 0, VeryHard: 0, Expert: 0, Human: 0 };
const KEEP_IDS = 20;

/** Saved on the device like the language setting (docs/progression.md §7). */
export const useProgressStore = create<ProgressState>()(
  persist(
    (set, get) => ({
      version: 1,
      totalXp: 0,
      wins: NO_WINS,
      awardIds: [],

      award: (kind, awardId, factor = 1, note = null) => {
        const s = get();
        if (s.awardIds.includes(awardId)) return null;
        const gained = Math.round(XP_PER_WIN[kind] * factor);
        const totalXp = s.totalXp + gained;
        set({
          totalXp,
          wins: { ...s.wins, [kind]: s.wins[kind] + 1 },
          awardIds: [...s.awardIds, awardId].slice(-KEEP_IDS),
        });
        return { gained, levelBefore: levelOf(s.totalXp).level, levelAfter: levelOf(totalXp).level, totalXp, note };
      },
    }),
    { name: 'quoridor-progress', version: 1 }
  )
);
