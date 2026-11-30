/**
 * Wire format of a BLE game (docs/ble-multiplayer.md §4) and the replay check (§3.1).
 * Pure functions, no React or plugin: the same code runs in `npm run test:net`.
 *
 * Canonical coordinates: the side that moves first ("S", firstSeat) is engine P1, starting
 * on row 0 and heading for row 8. The host's referee (QuoridorReferee.kt) uses the same.
 */
import type { QState } from '@engine/types';
import { PAWN_MOVES } from '@engine/types';
import { applyMove, encodeWallAction, getLegalPawnMoves, initBoard, wallLegalityChecker } from '@engine/board';
import type { Position, Wall } from '../types';

export const VIEW_FORMAT = 1;
const HEADER = 11;
export const NO_SEAT = 0xff;

export const ACTION_MOVE = 0x01;
export const ACTION_RESIGN = 0x02;
export const ACTION_REMATCH = 0x03;
export const ACTION_REMATCH_CANCEL = 0x04;
export const ACTION_VOID = 0x05;

export enum Status {
  Waiting = 0,
  Playing = 1,
  Over = 2,
}

export enum EndReason {
  None = 0,
  Goal = 1,
  Resign = 2,
  Forfeit = 3,
  Void = 4,
  PlyLimit = 5,
}

/** Rejection codes from the referee (§4.3). */
export const REJECT = {
  NOT_YOUR_TURN: 1,
  BAD_CODE: 2,
  NO_WALLS: 3,
  WALL_TAKEN: 4,
  GAME_OVER: 5,
  NOT_SEATED: 6,
  NOT_HOST: 7,
} as const;

export interface NetView {
  status: Status;
  endReason: EndReason;
  /** null when there is no winner (draw, void, still playing). */
  winnerSeat: 0 | 1 | null;
  firstSeat: 0 | 1;
  /** null if the referee does not know this device (should not happen). */
  yourSeat: 0 | 1 | null;
  /** bit0: seat 0 asked for a rematch, bit1: seat 1. */
  rematch: number;
  gameNo: number;
  plies: Uint8Array;
}

const seat = (b: number): 0 | 1 | null => (b === 0 || b === 1 ? b : null);

export function parseView(v: Uint8Array): NetView | null {
  if (v.length < HEADER || v[0] !== VIEW_FORMAT) return null;
  const plyCount = (v[9] << 8) | v[10];
  if (v.length !== HEADER + plyCount) return null;
  const firstSeat = seat(v[4]);
  if (firstSeat === null) return null;
  return {
    status: v[1] as Status,
    endReason: v[2] as EndReason,
    winnerSeat: seat(v[3]),
    firstSeat,
    yourSeat: seat(v[5]),
    rematch: v[6],
    gameNo: (v[7] << 8) | v[8],
    plies: v.slice(HEADER),
  };
}

/** Seat to move after `plyCount` plies. */
export const seatToMove = (firstSeat: 0 | 1, plyCount: number): 0 | 1 => (plyCount % 2 === 0 ? firstSeat : ((1 - firstSeat) as 0 | 1));

// --- Move codes (§4.2) ----------------------------------------------------------

export const pawnCode = (p: Position) => p.row * 9 + p.col;
export const wallCode = (w: { row: number; col: number; direction: 'horizontal' | 'vertical' }) =>
  (w.direction === 'horizontal' ? 81 : 145) + w.row * 8 + w.col;

export type DecodedPly =
  | { kind: 'pawn'; to: Position }
  | { kind: 'wall'; row: number; col: number; direction: 'horizontal' | 'vertical' };

export function decodePly(code: number): DecodedPly | null {
  if (code >= 0 && code <= 80) return { kind: 'pawn', to: { row: Math.floor(code / 9), col: code % 9 } };
  if (code >= 81 && code <= 208) {
    const horizontal = code <= 144;
    const idx = code - (horizontal ? 81 : 145);
    return { kind: 'wall', row: idx >> 3, col: idx & 7, direction: horizontal ? 'horizontal' : 'vertical' };
  }
  return null;
}

// --- Rotation (§6.2) ------------------------------------------------------------
// A player on side N sees the board turned 180° so that they too start at the bottom.
// Both maps are their own inverse and the rules are symmetric under them.

export const rotatePos = (p: Position): Position => ({ row: 8 - p.row, col: 8 - p.col });
export const rotateWall = <W extends { row: number; col: number }>(w: W): W => ({ ...w, row: 7 - w.row, col: 7 - w.col });

// --- Replay (§3.1) --------------------------------------------------------------

export interface Replay {
  /** Canonical engine state after the legal prefix of the log. */
  state: QState;
  /** Walls in canonical coordinates, with the seat that placed each. */
  walls: { row: number; col: number; direction: 'horizontal' | 'vertical'; seat: 0 | 1 }[];
  /** Index of the first illegal ply, or null if the whole log is legal. */
  illegalAt: number | null;
}

/**
 * Plays the move log through the real rules. A log the referee accepted can still be
 * illegal (the referee does not check adjacency, jumps or paths); that only happens with a
 * bug or mismatched versions, and the game is then void.
 */
export function replay(plies: Uint8Array, firstSeat: 0 | 1): Replay {
  let state = initBoard();
  const walls: Replay['walls'] = [];
  for (let i = 0; i < plies.length; i++) {
    const ply = decodePly(plies[i]);
    const mover = seatToMove(firstSeat, i);
    let action: number | undefined;
    if (ply?.kind === 'pawn') {
      const from = state.turn === 0 ? { row: state.p1_row, col: state.p1_col } : { row: state.p2_row, col: state.p2_col };
      action = getLegalPawnMoves(state).find((a) => {
        const d = PAWN_MOVES[a];
        return from.row + d.dr === ply.to.row && from.col + d.dc === ply.to.col;
      });
    } else if (ply?.kind === 'wall') {
      const left = state.turn === 0 ? state.p1_walls : state.p2_walls;
      const a = encodeWallAction(ply.row, ply.col, ply.direction);
      if (left > 0 && wallLegalityChecker(state)(a)) {
        action = a;
        walls.push({ row: ply.row, col: ply.col, direction: ply.direction, seat: mover });
      }
    }
    if (action === undefined) return { state, walls, illegalAt: i };
    state = applyMove(state, action);
    if (state.p1_row === 8 || state.p2_row === 0) {
      // Nothing may follow a winning move.
      return { state, walls, illegalAt: i + 1 < plies.length ? i + 1 : null };
    }
  }
  return { state, walls, illegalAt: null };
}

// --- The board as one player sees it --------------------------------------------

export interface MyBoard {
  /** Me on the model's "player" side (row 0 → row 8, drawn at the bottom). */
  playerPos: Position;
  aiPos: Position;
  playerWallsLeft: number;
  aiWallsLeft: number;
  walls: Wall[];
  myTurn: boolean;
}

/** The replayed position from `mySeat`'s point of view, rotated if they play side N. */
export function boardFor(r: Replay, firstSeat: 0 | 1, mySeat: 0 | 1, plyCount: number): MyBoard {
  const s = r.state;
  const south = mySeat === firstSeat;
  const p1 = { row: s.p1_row, col: s.p1_col };
  const p2 = { row: s.p2_row, col: s.p2_col };
  const walls: Wall[] = r.walls.map((w) => {
    const wall: Wall = { row: w.row, col: w.col, direction: w.direction, placedBy: w.seat === mySeat ? 'player' : 'ai' };
    return south ? wall : rotateWall(wall);
  });
  return {
    playerPos: south ? p1 : rotatePos(p2),
    aiPos: south ? p2 : rotatePos(p1),
    playerWallsLeft: south ? s.p1_walls : s.p2_walls,
    aiWallsLeft: south ? s.p2_walls : s.p1_walls,
    walls,
    myTurn: seatToMove(firstSeat, plyCount) === mySeat,
  };
}

/** Board-side input (my view) back to a wire code. */
export function codeForMove(to: Position, south: boolean): number {
  return pawnCode(south ? to : rotatePos(to));
}

export function codeForWall(w: Wall, south: boolean): number {
  return wallCode(south ? w : rotateWall(w));
}

// --- Disconnect judgement on the guest (§4.6) -----------------------------------

/**
 * The host vanished without a final result. The side to move loses (D4). A move I sent
 * whose outcome never came back (Timeout) counts as played.
 */
export function forfeitWinner(v: NetView, pendingTimeout: boolean): 0 | 1 {
  const toMove = seatToMove(v.firstSeat, v.plies.length + (pendingTimeout ? 1 : 0));
  return (1 - toMove) as 0 | 1;
}

// --- base64 -------------------------------------------------------------------

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
