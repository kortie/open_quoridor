/**
 * Checks for the XP curve and awards (docs/progression.md). Run with `npm run test:xp`.
 */
import { XP_PER_WIN, levelOf, need, xpForLevel } from './xp';
import { useProgressStore } from '../store/progressStore';

let failures = 0;
let checks = 0;
function check(ok: boolean, what: string) {
  checks++;
  if (!ok) {
    failures++;
    console.error('FAIL', what);
  }
}
const eq = (a: unknown, b: unknown, what: string) => check(a === b, `${what}: got ${a}, want ${b}`);

// §3 table: [level, need to the next, total to reach]
const TABLE: [number, number, number][] = [
  [1, 500, 0],
  [2, 550, 500],
  [3, 650, 1050],
  [5, 900, 2450],
  [10, 1850, 8750],
  [15, 3100, 20450],
  [20, 4650, 38950],
  [25, 6400, 65500],
  [30, 8300, 101200],
  [40, 12700, 203400],
  [50, 17650, 352150],
  [75, 32350, 963300],
  [100, 49750, 1975500],
];
for (const [level, n, total] of TABLE) {
  eq(need(level), n, `need(${level})`);
  eq(xpForLevel(level), total, `xpForLevel(${level})`);
}

// levelOf at and around each boundary
for (let level = 1; level <= 120; level++) {
  const at = xpForLevel(level);
  const info = levelOf(at);
  check(info.level === level && info.into === 0 && info.need === need(level), `levelOf(${at}) starts level ${level}`);
  if (level > 1) {
    const below = levelOf(at - 1);
    check(below.level === level - 1 && below.into === need(level - 1) - 1, `levelOf(${at - 1}) is the end of level ${level - 1}`);
  }
}
eq(levelOf(0).level, 1, 'start at level 1');
eq(levelOf(-5).level, 1, 'negative XP stays at level 1');

// About 100 Expert wins reach level 30
eq(levelOf(100 * XP_PER_WIN.Expert).level, 29, '100 Expert wins');
eq(levelOf(102 * XP_PER_WIN.Expert).level, 30, '102 Expert wins');
eq(XP_PER_WIN.Human, XP_PER_WIN.Expert, 'a person counts as Expert');

// Awards
const store = useProgressStore;
const a = store.getState().award('Expert', 'g1');
check(a !== null && a.gained === 1000 && a.levelBefore === 1 && a.levelAfter === 2, 'first Expert win: +1000, level 2');
eq(store.getState().award('Expert', 'g1'), null, 'same game pays once');
eq(store.getState().totalXp, 1000, 'total after the repeat');
const b = store.getState().award('Hard', 'g2', 0.5, 'undo');
check(b !== null && b.gained === 225 && b.note === 'undo', 'undo halves the XP');
const c = store.getState().award('Human', 'g3', 0, 'short');
check(c !== null && c.gained === 0 && c.note === 'short', 'short game pays nothing');
eq(store.getState().wins.Human, 1, 'short win still counted as a win');
eq(store.getState().totalXp, 1225, 'total XP');

console.log(`${checks} checks, ${failures} failures`);
if (failures) throw new Error(`${failures} XP checks failed`);
