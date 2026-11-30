/**
 * Checks for the BLE wire format and the replay check (docs/ble-multiplayer.md §8).
 * Run with `npm run test:net` (bundled by esbuild and run in Node; tsx does not work on Node 18).
 */
import { PAWN_MOVES } from '@engine/types';
import type { QState } from '@engine/types';
import { applyMove, decodeWallAction, getLegalPawnMoves, getMoves, getWinner, initBoard } from '@engine/board';
import { getValidMoves, isValidWallPlacement } from '../utils/gameLogic';
import type { Position, Wall } from '../types';
import {
  EndReason,
  Status,
  boardFor,
  codeForMove,
  codeForWall,
  decodePly,
  forfeitWinner,
  fromBase64,
  parseView,
  replay,
  rotatePos,
  rotateWall,
  seatToMove,
  toBase64,
  wallCode,
} from './protocol';

let failures = 0;
let checks = 0;
function check(ok: boolean, what: string) {
  checks++;
  if (!ok) {
    failures++;
    if (failures <= 10) console.error('FAIL:', what);
  }
}

let seed = 2024;
const rnd = (n: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};

const key = (ps: Position[]) => ps.map((p) => `${p.row},${p.col}`).sort().join(' ');

/** Engine action → wire code in canonical coordinates. */
function codeOf(state: QState, action: number): number {
  if (action < 12) {
    const d = PAWN_MOVES[action];
    const from = state.turn === 0 ? { row: state.p1_row, col: state.p1_col } : { row: state.p2_row, col: state.p2_col };
    return (from.row + d.dr) * 9 + from.col + d.dc;
  }
  return wallCode(decodeWallAction(action)!);
}

/** A random legal game as engine states and the wire log. */
function randomGame(maxPlies: number): { states: QState[]; plies: number[] } {
  let s = initBoard();
  const states = [s];
  const plies: number[] = [];
  for (let i = 0; i < maxPlies && getWinner(s) === 0; i++) {
    const moves = getMoves(s);
    // Mostly pawn moves so games last, with enough walls to exercise the path rule.
    const pawns = moves.filter((m) => m < 12);
    const action = rnd(3) === 0 || pawns.length === 0 ? moves[rnd(moves.length)] : pawns[rnd(pawns.length)];
    plies.push(codeOf(s, action));
    s = applyMove(s, action);
    states.push(s);
  }
  return { states, plies };
}

const sameState = (a: QState, b: QState) =>
  a.p1_row === b.p1_row &&
  a.p1_col === b.p1_col &&
  a.p2_row === b.p2_row &&
  a.p2_col === b.p2_col &&
  a.p1_walls === b.p1_walls &&
  a.p2_walls === b.p2_walls &&
  a.h_walls === b.h_walls &&
  a.v_walls === b.v_walls &&
  a.turn === b.turn;

// 1. Legal logs replay to the same position, and a broken ply is found where it is.
for (let g = 0; g < 300; g++) {
  const { states, plies } = randomGame(120);
  const r = replay(Uint8Array.from(plies), 0);
  check(r.illegalAt === null, `game ${g}: legal log rejected at ${r.illegalAt}`);
  check(sameState(r.state, states[states.length - 1]), `game ${g}: replayed state differs`);

  if (plies.length > 4 && getWinner(states[states.length - 1]) === 0) {
    const at = 1 + rnd(plies.length - 1);
    const s = states[at];
    const me = s.turn === 0 ? { row: s.p1_row, col: s.p1_col } : { row: s.p2_row, col: s.p2_col };
    // A pawn "move" three columns sideways: never legal, not even as a jump.
    const bad = me.col <= 5 ? me.row * 9 + me.col + 3 : me.row * 9 + me.col - 3;
    const broken = [...plies.slice(0, at), bad, ...plies.slice(at)];
    check(replay(Uint8Array.from(broken), 0).illegalAt === at, `game ${g}: illegal ply at ${at} not found`);

    // A wall on a spot already taken (if any wall is down by then).
    const wallPly = plies.slice(0, at).find((p) => p >= 81);
    if (wallPly !== undefined) {
      const dup = [...plies.slice(0, at), wallPly];
      check(replay(Uint8Array.from(dup), 0).illegalAt === at, `game ${g}: duplicate wall at ${at} not found`);
    }
  }
}

// Nothing may follow a winning move.
{
  const { states, plies } = randomGame(400);
  if (getWinner(states[states.length - 1]) !== 0) {
    const r = replay(Uint8Array.from([...plies, plies[plies.length - 2]]), 0);
    check(r.illegalAt === plies.length, 'ply after the winning move accepted');
  }
}

// 2. Rotation: side N's rotated board gives the same legal moves and walls as the rules.
for (let g = 0; g < 200; g++) {
  const { states, plies } = randomGame(1 + rnd(80));
  const s = states[states.length - 1];
  if (getWinner(s) !== 0) continue;
  const r = replay(Uint8Array.from(plies), 0);
  for (const mySeat of [0, 1] as const) {
    // firstSeat 0: seat 0 plays S (engine P1), seat 1 plays N (engine P2).
    const b = boardFor(r, 0, mySeat, plies.length);
    const myTurn = seatToMove(0, plies.length) === mySeat;
    check(b.myTurn === myTurn, `game ${g}: turn for seat ${mySeat}`);
    check(b.playerWallsLeft === (mySeat === 0 ? s.p1_walls : s.p2_walls), `game ${g}: walls left`);
    if (myTurn) {
      // Canonical destinations for the side to move, seen from this player.
      const from = s.turn === 0 ? { row: s.p1_row, col: s.p1_col } : { row: s.p2_row, col: s.p2_col };
      const dests = getLegalPawnMoves(s).map((a) => ({ row: from.row + PAWN_MOVES[a].dr, col: from.col + PAWN_MOVES[a].dc }));
      const mine = mySeat === 0 ? dests : dests.map(rotatePos);
      check(key(getValidMoves(b.playerPos, b.aiPos, b.walls)) === key(mine), `game ${g}: pawn moves for seat ${mySeat}`);
      // And the code sent for each of my moves decodes to the canonical destination.
      for (const m of getValidMoves(b.playerPos, b.aiPos, b.walls)) {
        const ply = decodePly(codeForMove(m, mySeat === 0));
        const want = mySeat === 0 ? m : rotatePos(m);
        check(ply?.kind === 'pawn' && ply.to.row === want.row && ply.to.col === want.col, `game ${g}: move code`);
      }
    }
    // Every wall: legal from my rotated view exactly when legal canonically.
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        for (const direction of ['horizontal', 'vertical'] as const) {
          const w: Wall = { row, col, direction, placedBy: 'player' };
          const canon = mySeat === 0 ? w : rotateWall(w);
          // p1 heads for row 8, p2 for row 0 in both frames.
          const canonLegal = isValidWallPlacement(canon, { row: s.p1_row, col: s.p1_col }, { row: s.p2_row, col: s.p2_col }, r.walls.map((x) => ({ ...x, placedBy: 'player' })));
          check(isValidWallPlacement(w, b.playerPos, b.aiPos, b.walls) === canonLegal, `game ${g}: wall ${row},${col},${direction} seat ${mySeat}`);
          const ply = decodePly(codeForWall(w, mySeat === 0));
          check(ply?.kind === 'wall' && ply.row === canon.row && ply.col === canon.col && ply.direction === direction, 'wall code');
        }
      }
    }
  }
}

// 3. View parsing, with the layout the Kotlin referee writes (QuoridorRefereeTest checks the same).
{
  const plies = [4 + 9, 81 + 3 * 8 + 3, 4 + 18];
  const bytes = Uint8Array.from([1, Status.Playing, EndReason.None, 0xff, 1, 0, 0b10, 0, 7, 0, plies.length, ...plies]);
  const v = parseView(bytes)!;
  check(v !== null, 'view parses');
  check(v.status === Status.Playing && v.winnerSeat === null && v.firstSeat === 1 && v.yourSeat === 0, 'view header');
  check(v.rematch === 0b10 && v.gameNo === 7 && v.plies.length === 3 && v.plies[1] === 81 + 27, 'view fields');
  check(parseView(bytes.slice(0, bytes.length - 1)) === null, 'short view rejected');
  check(parseView(Uint8Array.from([2, ...bytes.slice(1)])) === null, 'unknown format rejected');
  check(toBase64(fromBase64(toBase64(bytes))) === toBase64(bytes) && fromBase64(toBase64(bytes)).length === bytes.length, 'base64 round trip');

  // Host gone mid-game (§4.6): the side to move loses; a timed-out move of mine counts as played.
  check(forfeitWinner(v, false) === 1, 'forfeit: seat 0 to move after 3 plies with firstSeat 1 → seat 1 wins');
  check(forfeitWinner(v, true) === 0, 'forfeit with a pending move');
}

console.log(`${checks} checks, ${failures} failures`);
if (failures) throw new Error(`${failures} protocol checks failed`);
