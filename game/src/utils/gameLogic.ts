/**
 * The app's view of the rules. The rules themselves live in the AI engine
 * (backend/src/ai/board.ts); this file only converts between the UI's shapes
 * (Position, Wall lists) and the engine's QState. Do not re-implement a rule here:
 * the UI, the AI and the BLE multiplayer replay check must all agree.
 */
import { Cell, Wall, Position, GameState } from '../types';
import type { QState } from '@engine/types';
import { PAWN_MOVES } from '@engine/types';
import { encodeWallAction, getLegalPawnMoves, wallLegalityChecker } from '@engine/board';

export function initializeBoard(): Cell[][] {
  return Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => ({
      isPassable: true,
      walls: { top: false, bottom: false, left: false, right: false },
    }))
  );
}

export function initializeGame(level: string): Partial<GameState> {
  return {
    board: initializeBoard(),
    playerPos: { row: 0, col: 4 },
    aiPos: { row: 8, col: 4 },
    playerWallsLeft: 10,
    aiWallsLeft: 10,
    walls: [],
    currentTurn: 'player',
    gameStatus: 'playing',
    aiLevel: level as any,
    moveHistory: [],
    selectedCell: null,
    validMoves: [],
    validWalls: [],
    hoverCell: null,
  };
}

/**
 * Per-cell wall flags for `GameState.board`. Display data only (the rules read the
 * wall list); kept for code that still looks at cells.
 */
export function applyWallToBoard(board: Cell[][], wall: Wall): void {
  const { row: r, col: c } = wall;
  if (wall.direction === 'horizontal') {
    board[r][c].walls.bottom = true;
    board[r][c + 1].walls.bottom = true;
    board[r + 1][c].walls.top = true;
    board[r + 1][c + 1].walls.top = true;
  } else {
    board[r][c].walls.right = true;
    board[r + 1][c].walls.right = true;
    board[r][c + 1].walls.left = true;
    board[r + 1][c + 1].walls.left = true;
  }
}

function inRange(wall: Wall): boolean {
  return wall.row >= 0 && wall.row <= 7 && wall.col >= 0 && wall.col <= 7;
}

/**
 * Engine state with `p1` as engine P1 (goal row 8) and `p2` as P2 (goal row 0), P1 to
 * move. Walls-left counts are irrelevant to these checks and left at 10.
 */
function toQState(p1: Position, p2: Position, walls: Wall[]): QState {
  let h_walls = 0n;
  let v_walls = 0n;
  for (const w of walls) {
    if (!inRange(w)) continue;
    const bit = 1n << BigInt(w.row * 8 + w.col);
    if (w.direction === 'horizontal') h_walls |= bit;
    else v_walls |= bit;
  }
  return {
    p1_row: p1.row,
    p1_col: p1.col,
    p2_row: p2.row,
    p2_col: p2.col,
    p1_walls: 10,
    p2_walls: 10,
    h_walls,
    v_walls,
    turn: 0,
  };
}

/**
 * Cells the pawn at `pos` may move to, with the other pawn at `opponentPos`. Goal rows
 * do not matter for pawn moves, so this works for either side.
 */
export function getValidMoves(pos: Position, opponentPos: Position, walls: Wall[]): Position[] {
  return getLegalPawnMoves(toQState(pos, opponentPos, walls)).map((action) => {
    const d = PAWN_MOVES[action];
    return { row: pos.row + d.dr, col: pos.col + d.dc };
  });
}

/**
 * Overlap, crossing and "both players keep a path to their goal" (pawns ignored, official
 * rule). `playerPos` heads for row 8 and `aiPos` for row 0. Walls left is not checked here.
 */
export function isValidWallPlacement(wall: Wall, playerPos: Position, aiPos: Position, walls: Wall[]): boolean {
  if (!inRange(wall)) return false;
  return wallLegalityChecker(toQState(playerPos, aiPos, walls))(encodeWallAction(wall.row, wall.col, wall.direction));
}

export function getValidWallPositions(
  playerPos: Position,
  aiPos: Position,
  placedBy: 'player' | 'ai',
  walls: Wall[]
): Wall[] {
  const legal = wallLegalityChecker(toQState(playerPos, aiPos, walls));
  const valid: Wall[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      for (const direction of ['horizontal', 'vertical'] as const) {
        if (legal(encodeWallAction(row, col, direction))) valid.push({ row, col, direction, placedBy });
      }
    }
  }
  return valid;
}
