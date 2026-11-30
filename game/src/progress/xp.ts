/**
 * Experience and levels (docs/progression.md). Pure functions; the saved value is only the
 * total XP, so the curve can change without touching what is stored.
 */

export type XpKind = 'Easy' | 'Normal' | 'Hard' | 'VeryHard' | 'Expert' | 'Human';

export const XP_KINDS: readonly XpKind[] = ['Easy', 'Normal', 'Hard', 'VeryHard', 'Expert', 'Human'];

/** XP for one win against each opponent (§2). */
export const XP_PER_WIN: Record<XpKind, number> = {
  Easy: 100,
  Normal: 250,
  Hard: 450,
  VeryHard: 700,
  Expert: 1000,
  Human: 1000,
};

/** A game against a person counts only from this many plies on (§6). */
export const MIN_HUMAN_PLIES = 20;

/** XP needed to go from level `level` to the next one (§3). */
export function need(level: number): number {
  const base = 50 + 5 * Math.pow(level - 1, 1.5);
  return 10 * Math.round(base / 5) * 5;
}

/** Total XP at which `level` is reached. */
export function xpForLevel(level: number): number {
  let sum = 0;
  for (let l = 1; l < level; l++) sum += need(l);
  return sum;
}

export interface LevelInfo {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP the current level needs in all. */
  need: number;
}

export function levelOf(totalXp: number): LevelInfo {
  let level = 1;
  let rest = Math.max(0, Math.floor(totalXp));
  while (rest >= need(level)) {
    rest -= need(level);
    level++;
  }
  return { level, into: rest, need: need(level) };
}
