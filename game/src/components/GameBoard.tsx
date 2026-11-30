import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { useNetGameStore } from '../store/netGameStore';
import { XpGain } from './LevelBar';
import { Position, Wall } from '../types';
import { EndReason, REJECT } from '../net/protocol';
import { useT } from '../i18n';
import { HomeIcon, PawnMark } from './Icons';

const CELL_SIZE = 60;
const WALL_THICKNESS = 10;
const EDGE_THRESHOLD = 15;
const DIRECTION_THRESHOLD = CELL_SIZE * 2; // Must drag 2 cells to determine direction
/** Pointer travel (board units) below which a press on a wall edge counts as a tap. */
const TAP_SLOP = 12;
const boardSize = CELL_SIZE * 9;
const VIEW = boardSize + 20;

// Earth palette (see tailwind.config.js): moss = player, terracotta = AI, ochre = preview.
const PLAYER = '#606C38';
const AI = '#C66B3D';
const PREVIEW = '#C08E3A';
const INK = '#2E2419';
const SAND = '#E8DCC7';
const OAT = '#D4B895';

/**
 * The game model keeps the player on row 0 heading for row 8 (the engine's P1), but the
 * board is drawn upside down so the player starts at the bottom. A cell on model row r is
 * drawn on screen row 8 - r; a wall anchored on row r lies between rows r and r + 1, which
 * on screen is wall row 7 - r. Both maps are their own inverse.
 */
const viewRow = (row: number) => 8 - row;
const viewWallRow = (row: number) => 7 - row;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Index of the grid vertex (0..9) nearest a board coordinate. */
const nearestVertex = (v: number) => clamp(Math.round(v / CELL_SIZE), 0, 9);

interface DragState {
  type: 'piece' | 'wall' | null;
  startPos: { row: number; col: number } | null;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  direction: 'horizontal' | 'vertical' | null; // null until threshold crossed
  edgeType: 'horizontal' | 'vertical' | null; // which edge user started from
}

const NO_DRAG: DragState = {
  type: null,
  startPos: null,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0,
  direction: null,
  edgeType: null,
};

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Elapsed game time, frozen once the game has ended. */
const ElapsedTime: React.FC<{ start: number; end: number }> = ({ start, end }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (end) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [end]);
  return <>{formatElapsed((end || now) - start)}</>;
};

/** Largest square that fits the element, kept up to date as the viewport changes. */
function useSquareFit(ref: React.RefObject<HTMLElement>): number {
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize(Math.floor(Math.min(el.clientWidth, el.clientHeight)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

interface PawnProps {
  row: number;
  col: number;
  color: string;
  dim?: boolean;
}

const Pawn: React.FC<PawnProps> = ({ row, col, color, dim }) => (
  <g transform={`translate(${col * CELL_SIZE + CELL_SIZE / 2 + 10}, ${row * CELL_SIZE + CELL_SIZE / 2 + 10})`}>
    <ellipse cx="0" cy="21" rx="15" ry="4" fill={INK} opacity="0.3" />
    <g className="pawn-float" style={{ opacity: dim ? 0.55 : 1 }}>
      {/* body and head of a turned wooden pawn */}
      <path d="M -15 20 C -15 8 -8 2 0 2 C 8 2 15 8 15 20 Z" fill={color} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <rect x="-10" y="-1" width="20" height="5" rx="2.5" fill={color} stroke={INK} strokeWidth="2" />
      <circle cx="0" cy="-10" r="9" fill={color} stroke={INK} strokeWidth="2" />
      <circle cx="-3" cy="-13" r="3" fill={SAND} opacity="0.35" />
    </g>
  </g>
);

/**
 * A wall as a short run of laid stone blocks in the builder's colour: the one signature
 * of the board. Axis-aligned from (x1, y1) to (x2, y2).
 */
const StoneWall: React.FC<{ x1: number; y1: number; x2: number; y2: number; color: string; opacity?: number }> = ({
  x1,
  y1,
  x2,
  y2,
  color,
  opacity = 1,
}) => {
  const horizontal = y1 === y2;
  const length = horizontal ? x2 - x1 : y2 - y1;
  const blocks = Math.max(1, Math.round(length / 19));
  const half = WALL_THICKNESS / 2;
  const x = horizontal ? x1 : x1 - half;
  const y = horizontal ? y1 - half : y1;
  const w = horizontal ? length : WALL_THICKNESS;
  const h = horizontal ? WALL_THICKNESS : length;
  return (
    <g opacity={opacity}>
      <rect x={x + 1.5} y={y + 2.5} width={w} height={h} rx={2.5} fill={INK} opacity="0.35" />
      <rect x={x} y={y} width={w} height={h} rx={2.5} fill={color} stroke={INK} strokeWidth="1.4" />
      {Array.from({ length: blocks - 1 }, (_, i) => {
        const at = ((i + 1) * length) / blocks;
        return horizontal ? (
          <line key={i} x1={x1 + at} y1={y} x2={x1 + at} y2={y + h} stroke={INK} strokeWidth="1.2" opacity="0.7" />
        ) : (
          <line key={i} x1={x} y1={y1 + at} x2={x + w} y2={y1 + at} stroke={INK} strokeWidth="1.2" opacity="0.7" />
        );
      })}
      <line
        x1={horizontal ? x + 2 : x + 2}
        y1={horizontal ? y + 2 : y + 2}
        x2={horizontal ? x + w - 2 : x + 2}
        y2={horizontal ? y + 2 : y + h - 2}
        stroke={SAND}
        strokeWidth="1.2"
        opacity="0.35"
        strokeLinecap="round"
      />
    </g>
  );
};

interface GameBoardProps {
  onHome: () => void;
  /** 'ai' (default): against the on-device AI. 'net': against a nearby phone over BLE. */
  mode?: 'ai' | 'net';
}

/** What the board needs from a game, whichever store it comes from. */
interface BoardModel {
  playerPos: Position;
  aiPos: Position;
  validMoves: Position[];
  walls: Wall[];
  currentTurn: 'player' | 'ai';
  gameStatus: 'playing' | 'won' | 'lost' | 'draw';
  playerWallsLeft: number;
  aiWallsLeft: number;
  hoverCell: Position | null;
  gameStartTime: number;
  gameEndTime: number;
  setHoverCell: (cell: Position | null) => void;
  playerMove: (row: number, col: number) => void;
  playerPlaceWall: (wall: Wall) => void;
  resignGame: () => void;
}

export const GameBoard: React.FC<GameBoardProps> = ({ onHome, mode = 'ai' }) => {
  const t = useT();
  const net = mode === 'net';
  const aiGame = useGameStore();
  const netGame = useNetGameStore();
  const gameState: BoardModel = net ? netGame : aiGame;
  const { playerPos, aiPos, validMoves, walls, currentTurn, gameStatus, playerWallsLeft, aiWallsLeft } = gameState;
  const moveHistory = net ? [] : aiGame.moveHistory;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [dragState, setDragState] = useState<DragState>(NO_DRAG);
  const [previewWall, setPreviewWall] = useState<{ row: number; col: number; direction: 'horizontal' | 'vertical' } | null>(null);
  const [previewLine, setPreviewLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const size = useSquareFit(boxRef);

  const playing = gameStatus === 'playing';
  const myTurn = playing && currentTurn === 'player';
  const canGoBack = myTurn && moveHistory.some((m) => m.player === 'player');

  const resetDrag = () => {
    setDragState(NO_DRAG);
    setPreviewWall(null);
    setPreviewLine(null);
    gameState.setHoverCell(null);
  };

  /**
   * Board coordinates (SVG units, without the 10px frame) of a client point. The SVG
   * is scaled to fit the screen, so client pixels are not SVG units.
   */
  const toBoard = (clientX: number, clientY: number): { x: number; y: number } | null => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const scale = VIEW / rect.width;
    return { x: (clientX - rect.left) * scale - 10, y: (clientY - rect.top) * scale - 10 };
  };

  const getCellFromCoords = (clientX: number, clientY: number): { row: number; col: number } | null => {
    const p = toBoard(clientX, clientY);
    if (!p) return null;
    const col = Math.floor(p.x / CELL_SIZE);
    const row = Math.floor(p.y / CELL_SIZE);
    return row >= 0 && row <= 8 && col >= 0 && col <= 8 ? { row: viewRow(row), col } : null;
  };

  const getEdgeType = (clientX: number, clientY: number): { type: 'piece' | 'wall' | null; edgeType?: 'horizontal' | 'vertical' } => {
    const p = toBoard(clientX, clientY);
    if (!p) return { type: null };
    const { x, y } = p;

    // Check if pressing on the player's piece
    const playerX = playerPos.col * CELL_SIZE + CELL_SIZE / 2;
    const playerY = viewRow(playerPos.row) * CELL_SIZE + CELL_SIZE / 2;
    if (Math.sqrt((x - playerX) ** 2 + (y - playerY) ** 2) < 25) return { type: 'piece' };

    const posInCellX = x % CELL_SIZE;
    const posInCellY = y % CELL_SIZE;
    const nearLeft = posInCellX < EDGE_THRESHOLD;
    const nearRight = posInCellX > CELL_SIZE - EDGE_THRESHOLD;
    const nearTop = posInCellY < EDGE_THRESHOLD;
    const nearBottom = posInCellY > CELL_SIZE - EDGE_THRESHOLD;

    if ((nearLeft || nearRight) && playerWallsLeft > 0) return { type: 'wall', edgeType: 'vertical' };
    if ((nearTop || nearBottom) && playerWallsLeft > 0) return { type: 'wall', edgeType: 'horizontal' };
    return { type: null };
  };

  /** Move to the tapped cell if it is a legal destination. */
  const tryTapMove = (clientX: number, clientY: number): boolean => {
    const cell = getCellFromCoords(clientX, clientY);
    if (cell && validMoves.some((m) => m.row === cell.row && m.col === cell.col)) {
      gameState.playerMove(cell.row, cell.col);
      return true;
    }
    return false;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!myTurn) return;
    // Keep receiving move/up events for this touch or mouse drag even outside the board.
    e.currentTarget.setPointerCapture(e.pointerId);

    const edgeType = getEdgeType(e.clientX, e.clientY);

    // Tapping a highlighted cell moves there directly (dragging the piece also works).
    if (edgeType.type === null) {
      tryTapMove(e.clientX, e.clientY);
      return;
    }

    setDragState({
      type: edgeType.type,
      startPos: edgeType.type === 'piece' ? { row: playerPos.row, col: playerPos.col } : null,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      direction: null,
      edgeType: edgeType.edgeType || null,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState.type) return;

    if (dragState.type === 'piece' && dragState.startPos) {
      const cell = getCellFromCoords(e.clientX, e.clientY);
      if (cell) gameState.setHoverCell(cell);
      return;
    }

    const cur = toBoard(e.clientX, e.clientY);
    const start = toBoard(dragState.startX, dragState.startY);
    if (!cur || !start) return;

    const dx = cur.x - start.x;
    const dy = cur.y - start.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Determine direction once threshold crossed
    let direction = dragState.direction;
    if (direction === null && distance > DIRECTION_THRESHOLD) {
      direction = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
    }

    // Once the direction is known, the wall lies on the grid line nearest the press and is
    // anchored at the grid vertex nearest the press. It covers the two cells trailing the
    // vertex nearest the finger (the wall grows from the press until it is two cells long,
    // then slides behind the finger). It is cancelled while the finger is within one cell of
    // the press. (Screen coordinates; flipped on placement.)
    if (direction === 'horizontal') {
      const startV = nearestVertex(start.x);
      const curV = nearestVertex(cur.x);
      const span = curV - startV;
      const row = nearestVertex(start.y) - 1;
      const col = span > 0 ? curV - 2 : curV;
      const valid = Math.abs(span) >= 2 && row >= 0 && row < 8;
      setPreviewLine(null);
      setPreviewWall(valid ? { row, col, direction: 'horizontal' } : null);
    } else if (direction === 'vertical') {
      const startV = nearestVertex(start.y);
      const curV = nearestVertex(cur.y);
      const span = curV - startV;
      const col = nearestVertex(start.x) - 1;
      const row = span > 0 ? curV - 2 : curV;
      const valid = Math.abs(span) >= 2 && col >= 0 && col < 8;
      setPreviewLine(null);
      setPreviewWall(valid ? { row, col, direction: 'vertical' } : null);
    } else {
      setPreviewLine({ x1: start.x, y1: start.y, x2: cur.x, y2: cur.y });
    }

    setDragState((prev) => ({ ...prev, currentX: e.clientX, currentY: e.clientY, direction }));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState.type === 'piece' && dragState.startPos) {
      tryTapMove(e.clientX, e.clientY);
    } else if (dragState.type === 'wall' && previewWall && dragState.direction) {
      const wall: Wall = { row: viewWallRow(previewWall.row), col: previewWall.col, direction: previewWall.direction, placedBy: 'player' };
      gameState.playerPlaceWall(wall);
    } else if (dragState.type === 'wall') {
      // A press near a cell edge that barely moved was meant as a tap on that cell.
      const start = toBoard(dragState.startX, dragState.startY);
      const end = toBoard(e.clientX, e.clientY);
      if (start && end && Math.hypot(end.x - start.x, end.y - start.y) < TAP_SLOP) {
        tryTapMove(dragState.startX, dragState.startY);
      }
    }
    resetDrag();
  };

  const screen = netGame.ui?.screen;
  const pausedMs = net && screen?.type === 'InSession' ? screen.pausedMs : null;
  const turnLabel = !playing
    ? t.gameOver
    : !net
      ? myTurn ? t.myTurn : t.aiThinking
      : pausedMs != null
        ? t.nearby.reconnecting(Math.ceil(pausedMs / 1000))
        : netGame.sending
          ? t.nearby.sending
          : myTurn ? t.myTurn : t.nearby.theirTurn;
  const levelLabel = t.levels[aiGame.aiLevel] ?? aiGame.aiLevel;
  const opponentLabel = net ? netGame.opponentName || t.nearby.opponent : 'AI';
  const headerLabel = net ? opponentLabel : levelLabel;

  /** BLE game: leaving a game in progress counts as resigning, so ask first. */
  const handleHome = () => {
    if (net && playing && netGame.inGame) setConfirmLeave(true);
    else onHome();
  };

  const won = gameStatus === 'won';
  const resultTitle = !net
    ? won ? t.won : t.lost
    : netGame.result === 'void' ? t.nearby.voided : gameStatus === 'draw' ? t.nearby.draw : won ? t.won : t.lost;
  const resultColor = won ? PLAYER : gameStatus === 'draw' ? OAT : AI;

  return (
    <div className="app-screen flex flex-col px-3 pt-3 pb-4 gap-3 select-none text-sand">
      {/* Top bar: home, elapsed time, level */}
      <header className="flex items-center justify-between gap-2 text-sand">
        <button
          onClick={handleHome}
          aria-label={t.goHome}
          className="w-11 h-11 rounded-2xl bg-bark border border-clay/50 text-oat flex items-center justify-center active:scale-90"
        >
          <HomeIcon />
        </button>
        <div className="font-num font-bold text-2xl tabular-nums tracking-wider">
          <ElapsedTime start={gameState.gameStartTime} end={gameState.gameEndTime} />
        </div>
        <div className="px-3 py-1.5 rounded-full bg-bark border border-clay/50 text-sm font-bold text-oat whitespace-nowrap">
          <span className="inline-block max-w-[9rem] truncate align-bottom">{headerLabel}</span>
        </div>
      </header>

      {/* BLE game notices: the log failed the rules check, or the referee refused a move */}
      {net && netGame.syncError && (
        <p className="text-center text-sm font-bold text-terracotta">{t.nearby.syncError}</p>
      )}
      {net && !netGame.syncError && netGame.rejected !== null && (
        <p className="text-center text-sm text-terracotta">
          {netGame.rejected === REJECT.NOT_YOUR_TURN ? t.nearby.notYourTurn : t.nearby.moveRefused}
        </p>
      )}

      {/* Status: walls left and whose turn */}
      <div className="flex items-center justify-between text-sm">
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-sand text-ground">
          <PawnMark color={PLAYER} /> {t.me} · {t.walls} <b className="font-num">{playerWallsLeft}</b>
        </div>
        <div
          className={`px-2 py-1 font-bold ${myTurn ? 'text-sage' : playing ? 'text-terracotta animate-pulse' : 'text-oat'}`}
        >
          {turnLabel}
        </div>
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-sand text-ground">
          <span className="max-w-[5.5rem] truncate">{opponentLabel}</span> · {t.walls} <b className="font-num">{aiWallsLeft}</b> <PawnMark color={AI} />
        </div>
      </div>

      {/* Board: the largest square that fits the remaining space */}
      <div ref={boxRef} className="flex-1 min-h-0 flex items-center justify-center">
        {size > 0 && (
          <svg
            ref={svgRef}
            width={size}
            height={size}
            viewBox={`0 0 ${VIEW} ${VIEW}`}
            className="rounded-[20px] shadow-board"
            // touch-action none stops the browser from turning a drag on the board into a scroll.
            style={{ touchAction: 'none', background: '#3B2F23' }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={resetDrag}
          >

            {/* Cells */}
            {Array.from({ length: 9 }, (_, screenRow) =>
              Array.from({ length: 9 }, (_, col) => {
                const row = viewRow(screenRow);
                const isValid = validMoves.some((m) => m.row === row && m.col === col);
                const isHover =
                  gameState.hoverCell?.row === row && gameState.hoverCell?.col === col && dragState.type === 'piece';
                const x = col * CELL_SIZE + 10;
                const y = screenRow * CELL_SIZE + 10;
                // Goal rows are outlined in the colour of the side that must reach them.
                const goal = row === 8 ? PLAYER : row === 0 ? AI : 'none';
                return (
                  <g key={`cell-${row}-${col}`}>
                    <rect
                      x={x + 4}
                      y={y + 4}
                      width={CELL_SIZE - 8}
                      height={CELL_SIZE - 8}
                      rx={8}
                      fill={isHover ? '#8B9D83' : (row + col) % 2 === 0 ? SAND : OAT}
                      stroke={goal}
                      strokeOpacity={0.8}
                      strokeWidth={2.5}
                    />
                    {isValid && dragState.type !== 'wall' && (
                      <circle
                        cx={x + CELL_SIZE / 2}
                        cy={y + CELL_SIZE / 2}
                        r={8}
                        fill={PLAYER}
                        className="move-dot"
                      />
                    )}
                  </g>
                );
              })
            )}

            {/* Preview line while dragging (follows the finger) */}
            {previewLine && dragState.type === 'wall' && (
              <line
                {...previewLine}
                stroke={PREVIEW}
                strokeWidth={dragState.direction ? WALL_THICKNESS : 3}
                strokeLinecap="round"
                strokeDasharray={dragState.direction ? undefined : '6 6'}
                opacity="0.9"
              />
            )}

            {/* Snapped preview wall (after direction determined) */}
            {previewWall && dragState.direction && (
              <StoneWall
                x1={previewWall.direction === 'horizontal' ? previewWall.col * CELL_SIZE + 13 : (previewWall.col + 1) * CELL_SIZE + 10}
                y1={previewWall.direction === 'horizontal' ? (previewWall.row + 1) * CELL_SIZE + 10 : previewWall.row * CELL_SIZE + 13}
                x2={previewWall.direction === 'horizontal' ? (previewWall.col + 2) * CELL_SIZE + 7 : (previewWall.col + 1) * CELL_SIZE + 10}
                y2={previewWall.direction === 'horizontal' ? (previewWall.row + 1) * CELL_SIZE + 10 : (previewWall.row + 2) * CELL_SIZE + 7}
                color={PREVIEW}
                opacity={0.75}
              />
            )}

            {/* Walls on board */}
            {walls.map((wall, idx) => {
              const x = wall.col * CELL_SIZE + 10;
              const y = viewWallRow(wall.row) * CELL_SIZE + 10;
              const horizontal = wall.direction === 'horizontal';
              return (
                <StoneWall
                  key={`wall-${idx}`}
                  x1={horizontal ? x + 3 : x + CELL_SIZE}
                  y1={horizontal ? y + CELL_SIZE : y + 3}
                  x2={horizontal ? x + CELL_SIZE * 2 - 3 : x + CELL_SIZE}
                  y2={horizontal ? y + CELL_SIZE : y + CELL_SIZE * 2 - 3}
                  color={wall.placedBy === 'player' ? PLAYER : AI}
                />
              );
            })}

            <Pawn row={viewRow(aiPos.row)} col={aiPos.col} color={AI} />
            <Pawn row={viewRow(playerPos.row)} col={playerPos.col} color={PLAYER} dim={dragState.type === 'piece'} />
          </svg>
        )}
      </div>

      <p className="text-center text-xs text-oat/80">{t.howTo}</p>

      {/* Bottom actions */}
      <footer className="grid grid-cols-2 gap-3">
        {/* No undo against a person. */}
        {!net && (
          <button
            onClick={() => aiGame.goBack()}
            disabled={!canGoBack}
            className="py-3 rounded-2xl font-bold bg-bark border border-clay/50 text-sand active:scale-95 disabled:opacity-40"
          >
            {t.goBack}
          </button>
        )}
        <button
          onClick={() => setConfirmResign(true)}
          disabled={!playing || (net && !netGame.inGame)}
          className={`py-3 rounded-2xl font-bold bg-bark border border-terracotta/70 text-terracotta active:scale-95 disabled:opacity-40 ${
            net ? 'col-span-2' : ''
          }`}
        >
          {t.resign}
        </button>
      </footer>

      {/* Resign confirmation */}
      {confirmResign && playing && (
        <Overlay>
          <p className="text-lg font-bold">{t.resignConfirm}</p>
          <div className="grid grid-cols-2 gap-3 w-full">
            <button
              onClick={() => setConfirmResign(false)}
              className="py-3 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95"
            >
              {t.keepPlaying}
            </button>
            <button
              onClick={() => {
                setConfirmResign(false);
                gameState.resignGame();
              }}
              className="py-3 rounded-2xl font-bold bg-terracotta text-sand shadow-rest active:scale-95"
            >
              {t.resignYes}
            </button>
          </div>
        </Overlay>
      )}

      {/* BLE game: leaving during a game */}
      {confirmLeave && playing && (
        <Overlay>
          <p className="text-lg font-bold">{t.nearby.leaveConfirm}</p>
          <p className="text-sm text-bark/80">{t.nearby.leaveCountsAsResign}</p>
          <div className="grid grid-cols-2 gap-3 w-full">
            <button
              onClick={() => setConfirmLeave(false)}
              className="py-3 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95"
            >
              {t.keepPlaying}
            </button>
            <button
              onClick={() => {
                setConfirmLeave(false);
                onHome();
              }}
              className="py-3 rounded-2xl font-bold bg-terracotta text-sand shadow-rest active:scale-95"
            >
              {t.nearby.leaveYes}
            </button>
          </div>
        </Overlay>
      )}

      {/* Result */}
      {!playing && (
        <Overlay>
          <PawnMark color={resultColor} size={48} />
          <p className={`font-display text-4xl ${won ? 'text-moss' : gameStatus === 'draw' ? 'text-bark' : 'text-terracotta'}`}>
            {resultTitle}
          </p>
          <p className="text-sm text-bark/80 font-num tabular-nums">
            {net && netGame.endReason !== EndReason.Goal && netGame.endReason !== EndReason.None && (
              <>{t.nearby.endReasons[netGame.endReason]} · </>
            )}
            {headerLabel} · {formatElapsed(gameState.gameEndTime - gameState.gameStartTime)}
          </p>
          {won && (net ? netGame.xp : aiGame.xp) && <XpGain award={(net ? netGame.xp : aiGame.xp)!} />}
          {net ? (
            <>
              {netGame.rematchTheirs && !netGame.rematchMine && !netGame.opponentLeft && (
                <p className="text-sm font-bold text-moss">{t.nearby.rematchOffered}</p>
              )}
              {netGame.opponentLeft && (
                <p className="text-sm text-bark/80">{netGame.linkLost ? t.nearby.linkLost : t.nearby.opponentLeft}</p>
              )}
              <div className="grid grid-cols-2 gap-3 w-full">
                <button onClick={onHome} className="py-3 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95">
                  {t.nearby.toLobby}
                </button>
                <button
                  onClick={() => (netGame.rematchMine ? netGame.cancelRematch() : netGame.requestRematch())}
                  disabled={netGame.opponentLeft}
                  className="py-3 rounded-2xl font-bold bg-moss text-sand shadow-rest active:scale-95 disabled:opacity-40"
                >
                  {netGame.rematchMine ? t.nearby.rematchWaiting : t.nearby.rematch}
                </button>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-3 w-full">
              <button onClick={onHome} className="py-3 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95">
                {t.home}
              </button>
              <button
                onClick={() => aiGame.startGame(aiGame.aiLevel)}
                className="py-3 rounded-2xl font-bold bg-moss text-sand shadow-rest active:scale-95"
              >
                {t.playAgain}
              </button>
            </div>
          )}
        </Overlay>
      )}
    </div>
  );
};

const Overlay: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="fixed inset-0 z-20 flex items-center justify-center bg-ground/70 p-6">
    <div className="parchment w-full max-w-xs p-6 flex flex-col items-center gap-3 text-center animate-pop">
      {children}
    </div>
  </div>
);
