/**
 * The native Proximity plugin (game/android/.../ProximityPlugin.kt, docs/ble-multiplayer.md §5).
 * Only exists in the Android app.
 */
import { Capacitor, registerPlugin, type PermissionState, type PluginListenerHandle } from '@capacitor/core';

export type ScreenJson =
  | { type: 'NeedsName'; maxBytes: number }
  | { type: 'RadioProblem'; status: RadioStatus }
  | { type: 'Home'; canCreateRoom: boolean }
  | { type: 'Searching' }
  | { type: 'ManualPick'; candidates: { index: number; proximity: 'Near' | 'Medium' | 'Far'; rssi: number }[] }
  | { type: 'Confirm'; peerName: string; sas: string; remainingMs: number; waitingForPeer: boolean }
  | { type: 'CodeWaiting'; sas?: string | null }
  | { type: 'Joining' }
  | {
      type: 'InSession';
      isHost: boolean;
      pausedMs?: number | null;
      sessionCode?: string | null;
      pendingCodeJoins: { id: number; displayName: string; sas: string }[];
    }
  | { type: 'Failed'; reason: FailureReason };

export type RadioStatus =
  | 'Ready'
  | 'BluetoothOff'
  | 'PermissionNeeded'
  | 'PermissionDeniedForever'
  | 'BackgroundRestricted'
  | 'Unsupported';

export type FailureReason =
  | 'NoCandidate'
  | 'GameMismatch'
  | 'SessionConflict'
  | 'NoSessionToWatch'
  | 'NoHostCapable'
  | 'HostBidTie'
  | 'SessionFull'
  | 'Rejected'
  | 'Timeout'
  | 'Cancelled'
  | 'Internal';

/** UiAction names the library offers on the current screen. */
export type UiActionName = string;

export interface UiStateJson {
  screen: ScreenJson;
  actions: UiActionName[];
}

export interface ViewJson {
  revision: number;
  data: string;
}

export interface ParticipantJson {
  id: number;
  name: string;
  role: 'Player' | 'Spectator';
  me: boolean;
}

export interface ClientStateJson {
  state: 'syncing' | 'live' | 'paused' | 'ended';
  result?: string | null;
}

export type ActionOutcomeName =
  | 'Accepted'
  | 'Rejected'
  | 'NotAllowed'
  | 'TooLarge'
  | 'RateLimited'
  | 'NotLive'
  | 'Timeout'
  | 'NoSession';

export interface ActionOutcome {
  outcome: ActionOutcomeName;
  code?: number;
}

export type DispatchType =
  | { type: 'CreateRoom' | 'Bump' | 'Accept' | 'Decline' | 'Cancel' | 'Retry' | 'Leave' | 'EndSession' | 'TurnOnBluetooth' | 'OpenSettings' }
  | { type: 'Pick'; index: number }
  | { type: 'JoinWithCode'; code: string }
  | { type: 'AnswerCodeJoin'; id: number; accept: boolean };

interface ProximityPlugin {
  isSupported(): Promise<{ supported: boolean; reason?: 'no-ble' | 'no-advertise' }>;
  start(opts: { displayName?: string }): Promise<void>;
  stop(): Promise<void>;
  dispatch(opts: DispatchType): Promise<void>;
  sendAction(opts: { data: string }): Promise<ActionOutcome>;
  voidGame(): Promise<ActionOutcome>;
  snapshot(): Promise<{ ui?: UiStateJson; view?: ViewJson; participants?: { list: ParticipantJson[] }; clientState?: ClientStateJson }>;
  requestPermissions(opts?: { permissions: string[] }): Promise<{ nearby: PermissionState }>;
  addListener(e: 'ui', cb: (s: UiStateJson) => void): Promise<PluginListenerHandle>;
  addListener(e: 'view', cb: (v: ViewJson) => void): Promise<PluginListenerHandle>;
  addListener(e: 'participants', cb: (p: { list: ParticipantJson[] }) => void): Promise<PluginListenerHandle>;
  addListener(e: 'clientState', cb: (s: ClientStateJson) => void): Promise<PluginListenerHandle>;
}

export const Proximity = registerPlugin<ProximityPlugin>('Proximity');

/** Nearby play needs the Android app (and, checked at run time, BLE advertising). */
export const hasProximity = () => Capacitor.getPlatform() === 'android';

/** Bytes of a display name (the library limits names by UTF-8 bytes). */
export const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
