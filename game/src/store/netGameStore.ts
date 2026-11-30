/**
 * A game against a nearby player over BLE (docs/ble-multiplayer.md §6.2).
 *
 * The host's referee owns the game; this store only mirrors its view. Each view's move log
 * is replayed through the rules (protocol.replay) and shown from this device's side: me as
 * "player" at the bottom, the other phone as "ai". Nothing is drawn optimistically: my own
 * move appears when the view comes back, and input is locked while it is on its way.
 */
import { create } from 'zustand';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Position, Wall } from '../types';
import { getValidMoves, isValidWallPlacement } from '../utils/gameLogic';
import {
  ACTION_MOVE,
  ACTION_REMATCH,
  ACTION_REMATCH_CANCEL,
  ACTION_RESIGN,
  EndReason,
  NetView,
  Status,
  boardFor,
  codeForMove,
  codeForWall,
  forfeitWinner,
  fromBase64,
  parseView,
  replay,
  toBase64,
} from '../net/protocol';
import { Proximity, type ClientStateJson, type ParticipantJson, type UiStateJson } from '../services/proximity';
import { useProgressStore, type Award } from './progressStore';
import { MIN_HUMAN_PLIES } from '../progress/xp';

/** Pays a won game once, if it ran long enough (docs/progression.md §5, §6). */
function awardWin(gameStartTime: number, gameNo: number, plies: number): Award | null {
  const short = plies < MIN_HUMAN_PLIES;
  return useProgressStore.getState().award('Human', `net-${gameStartTime}-${gameNo}`, short ? 0 : 1, short ? 'short' : null);
}

export type NetResult = 'won' | 'lost' | 'draw' | 'void';

interface NetGameState {
  // Lobby and link
  ui: UiStateJson | null;
  link: ClientStateJson['state'] | null;
  participants: ParticipantJson[];

  // Game, from the latest view
  view: NetView | null;
  mySeat: 0 | 1 | null;
  /** True once a view with a game in it has arrived in this session. */
  inGame: boolean;
  playerPos: Position;
  aiPos: Position;
  walls: Wall[];
  validMoves: Position[];
  playerWallsLeft: number;
  aiWallsLeft: number;
  currentTurn: 'player' | 'ai';
  gameStatus: 'playing' | 'won' | 'lost' | 'draw';
  result: NetResult | null;
  endReason: EndReason;
  gameStartTime: number;
  gameEndTime: number;
  hoverCell: Position | null;
  /** The move log failed the replay check: the game is void (§3.1). */
  syncError: boolean;

  /** A move is on its way; input is locked until the view shows it. */
  sending: boolean;
  /** I sent a move and its outcome never came back: it counts as played (§4.6). */
  pendingTimeout: boolean;
  /** Last rejection code from the referee, for a short notice. */
  rejected: number | null;

  opponentName: string;
  rematchMine: boolean;
  rematchTheirs: boolean;
  opponentLeft: boolean;
  /** This phone lost the session (not the other player leaving it). */
  linkLost: boolean;
  /** XP paid for this game's win, for the result screen. */
  xp: Award | null;

  open: (displayName: string | undefined) => Promise<void>;
  close: () => Promise<void>;
  playerMove: (row: number, col: number) => void;
  playerPlaceWall: (wall: Wall) => void;
  resignGame: () => void;
  requestRematch: () => void;
  cancelRematch: () => void;
  /** Leave the session. Resigns first when a game is on (§4.6). */
  leave: () => Promise<void>;
  /** Back from the board to the lobby (after leave, or once the session is gone). */
  dismissGame: () => void;
  setHoverCell: (cell: Position | null) => void;
}

const START_P1: Position = { row: 0, col: 4 };
const START_P2: Position = { row: 8, col: 4 };

const initial = {
  ui: null,
  link: null,
  participants: [],
  view: null,
  mySeat: null,
  inGame: false,
  playerPos: START_P1,
  aiPos: START_P2,
  walls: [],
  validMoves: [],
  playerWallsLeft: 10,
  aiWallsLeft: 10,
  currentTurn: 'player' as const,
  gameStatus: 'playing' as const,
  result: null,
  endReason: EndReason.None,
  gameStartTime: 0,
  gameEndTime: 0,
  hoverCell: null,
  syncError: false,
  sending: false,
  pendingTimeout: false,
  rejected: null,
  opponentName: '',
  rematchMine: false,
  rematchTheirs: false,
  opponentLeft: false,
  linkLost: false,
  xp: null,
};

let listeners: PluginListenerHandle[] = [];
/** Ply count when my last move was sent; the lock lifts once the log is longer. */
let sentAtPly = -1;

function resultFor(v: NetView, mySeat: 0 | 1): NetResult {
  if (v.endReason === EndReason.Void) return 'void';
  if (v.winnerSeat === null) return 'draw';
  return v.winnerSeat === mySeat ? 'won' : 'lost';
}

const statusOf = (r: NetResult | null): NetGameState['gameStatus'] =>
  r === null ? 'playing' : r === 'won' ? 'won' : r === 'lost' ? 'lost' : 'draw';

export const useNetGameStore = create<NetGameState>((set, get) => {
  /** Sends one action; resolves with the outcome name (or 'Error' if the bridge failed). */
  const send = async (bytes: number[]) => {
    try {
      return await Proximity.sendAction({ data: toBase64(new Uint8Array(bytes)) });
    } catch {
      return { outcome: 'NoSession' as const };
    }
  };

  const onView = (data: string) => {
    const v = parseView(fromBase64(data));
    if (!v) return;
    const prev = get().view;
    const mySeat = v.yourSeat;
    if (mySeat === null || v.status === Status.Waiting) {
      set({ view: v, mySeat });
      return;
    }

    const r = replay(v.plies, v.firstSeat);
    const newGame = !prev || prev.gameNo !== v.gameNo || !get().inGame;
    const now = Date.now();
    const patch: Partial<NetGameState> = { view: v, mySeat, inGame: true };

    if (newGame) {
      Object.assign(patch, {
        gameStartTime: now,
        gameEndTime: 0,
        syncError: false,
        sending: false,
        pendingTimeout: false,
        rejected: null,
        xp: null,
      });
      sentAtPly = -1;
    }
    if (sentAtPly >= 0 && v.plies.length > sentAtPly) {
      sentAtPly = -1;
      Object.assign(patch, { sending: false, pendingTimeout: false });
    }

    if (r.illegalAt !== null && v.status === Status.Playing) {
      // Bug or version mismatch. The host ends the game for both; the guest waits for that.
      patch.syncError = true;
      if (get().ui?.screen.type === 'InSession' && (get().ui?.screen as { isHost?: boolean }).isHost) {
        Proximity.voidGame().catch(() => undefined);
      }
    }

    const b = boardFor(r, v.firstSeat, mySeat, v.plies.length);
    const over = v.status === Status.Over;
    const result = over ? resultFor(v, mySeat) : null;
    const opponentBit = 1 << (1 - mySeat);
    Object.assign(patch, {
      playerPos: b.playerPos,
      aiPos: b.aiPos,
      walls: b.walls,
      playerWallsLeft: b.playerWallsLeft,
      aiWallsLeft: b.aiWallsLeft,
      currentTurn: b.myTurn ? 'player' : 'ai',
      result,
      gameStatus: statusOf(result),
      endReason: v.endReason,
      rematchMine: (v.rematch & (1 << mySeat)) !== 0,
      rematchTheirs: (v.rematch & opponentBit) !== 0,
    });
    if (over && !get().gameEndTime) patch.gameEndTime = now;
    if (result === 'won' && (newGame || !get().xp)) {
      patch.xp = awardWin(patch.gameStartTime ?? get().gameStartTime, v.gameNo, v.plies.length);
    }
    set(patch);
    refreshMoves();
  };

  /** Legal moves for my pawn, or none when it is not my turn or input is locked. */
  const refreshMoves = () => {
    const s = get();
    const canMove = s.gameStatus === 'playing' && s.currentTurn === 'player' && !s.sending && !s.syncError && s.link !== 'paused';
    set({ validMoves: canMove ? getValidMoves(s.playerPos, s.aiPos, s.walls) : [] });
  };

  /** The host is gone with no final result: judge by whose turn it was (§4.6, D4). */
  const judgeLostHost = () => {
    const s = get();
    if (!s.view || s.mySeat === null || s.view.status !== Status.Playing || s.result) return;
    const winner = forfeitWinner(s.view, s.pendingTimeout);
    const result: NetResult = winner === s.mySeat ? 'won' : 'lost';
    const xp = result === 'won' ? awardWin(s.gameStartTime, s.view.gameNo, s.view.plies.length) : null;
    set({ result, gameStatus: statusOf(result), endReason: EndReason.Forfeit, gameEndTime: Date.now(), opponentLeft: true, linkLost: true, sending: false, xp });
    refreshMoves();
  };

  const onParticipants = (list: ParticipantJson[]) => {
    const other = list.find((p) => !p.me && p.role === 'Player');
    const s = get();
    set({
      participants: list,
      opponentName: other?.name ?? s.opponentName,
      // Someone was here and has gone: no rematch with them.
      opponentLeft: s.inGame && !other ? true : s.opponentLeft,
    });
  };

  const onLink = (c: ClientStateJson) => {
    set({ link: c.state });
    if (c.state === 'ended') judgeLostHost();
    refreshMoves();
  };

  const onUi = (ui: UiStateJson) => {
    const wasInSession = get().ui?.screen.type === 'InSession';
    set({ ui });
    // Dropped out of the session (host gone, link failed) during a game.
    if (wasInSession && ui.screen.type !== 'InSession') judgeLostHost();
  };

  const sendMove = async (code: number) => {
    const s = get();
    if (!s.view) return;
    sentAtPly = s.view.plies.length;
    set({ sending: true, rejected: null, validMoves: [] });
    const o = await send([ACTION_MOVE, code]);
    if (o.outcome === 'Accepted') return; // the lock lifts when the view shows the move
    if (o.outcome === 'Timeout') {
      set({ pendingTimeout: true });
      return; // keep the lock; the next view settles it
    }
    sentAtPly = -1;
    set({ sending: false, rejected: o.outcome === 'Rejected' ? (o.code ?? null) : null });
    refreshMoves();
  };

  return {
    ...initial,

    open: async (displayName) => {
      await get().close();
      set({ ...initial });
      listeners = await Promise.all([
        Proximity.addListener('ui', onUi),
        Proximity.addListener('view', (v) => onView(v.data)),
        Proximity.addListener('participants', (p) => onParticipants(p.list)),
        Proximity.addListener('clientState', onLink),
      ]);
      await Proximity.start({ displayName });
      // Anything sent before the listeners were attached.
      const snap = await Proximity.snapshot();
      if (snap.ui) onUi(snap.ui);
      if (snap.participants) onParticipants(snap.participants.list);
      if (snap.clientState) onLink(snap.clientState);
      if (snap.view) onView(snap.view.data);
    },

    close: async () => {
      const old = listeners;
      listeners = [];
      await Promise.all(old.map((l) => l.remove()));
      if (old.length) await Proximity.stop().catch(() => undefined);
      sentAtPly = -1;
    },

    playerMove: (row, col) => {
      const s = get();
      if (!s.validMoves.some((m) => m.row === row && m.col === col) || s.mySeat === null || !s.view) return;
      sendMove(codeForMove({ row, col }, s.mySeat === s.view.firstSeat));
    },

    playerPlaceWall: (wall) => {
      const s = get();
      if (s.gameStatus !== 'playing' || s.currentTurn !== 'player' || s.sending || s.syncError) return;
      if (s.playerWallsLeft <= 0 || s.mySeat === null || !s.view) return;
      // The rules are symmetric under the 180° turn, so check in my own coordinates.
      if (!isValidWallPlacement(wall, s.playerPos, s.aiPos, s.walls)) return;
      sendMove(codeForWall(wall, s.mySeat === s.view.firstSeat));
    },

    resignGame: () => {
      if (get().gameStatus !== 'playing') return;
      send([ACTION_RESIGN]);
    },

    requestRematch: () => {
      if (get().opponentLeft) return;
      send([ACTION_REMATCH]);
    },

    cancelRematch: () => {
      send([ACTION_REMATCH_CANCEL]);
    },

    leave: async () => {
      const s = get();
      const screen = s.ui?.screen;
      const isHost = screen?.type === 'InSession' && screen.isHost;
      // The host's own leave ends the session without telling the referee, so resign first
      // and wait for it to be applied; the guest then sees the win (§4.6). A guest's leave
      // already counts as resigning on the host.
      if (s.inGame && s.gameStatus === 'playing') {
        if (isHost) await send([ACTION_RESIGN]);
        // Settled here so that dropping out of the session is not judged by turn.
        set({ result: 'lost', gameStatus: 'lost', endReason: EndReason.Resign, gameEndTime: Date.now(), validMoves: [] });
      }
      if (screen?.type === 'InSession') await Proximity.dispatch({ type: 'Leave' }).catch(() => undefined);
    },

    dismissGame: () => {
      sentAtPly = -1;
      const { ui, link, participants } = get();
      set({ ...initial, ui, link, participants });
    },

    setHoverCell: (cell) => set({ hoverCell: cell }),
  };
});
