import React, { useEffect, useState } from 'react';
import { GameBoard } from '../components/GameBoard';
import { LangToggle } from '../components/LangToggle';
import { useNetGameStore } from '../store/netGameStore';
import { Proximity, utf8Bytes, type ScreenJson } from '../services/proximity';
import { useT } from '../i18n';

const NAME_KEY = 'nickname';
const MAX_NAME_BYTES = 32;

const loadName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};

const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Not remembered; asked again next time.
  }
};

const primary = 'w-full py-3 rounded-2xl font-bold bg-ochre text-ground shadow-rest active:scale-95 disabled:opacity-40';
const secondary = 'w-full py-3 rounded-2xl font-bold bg-bark border border-clay/50 text-sand active:scale-95 disabled:opacity-40';

/**
 * Finding a nearby player and the game against them (docs/ble-multiplayer.md §6.1). The
 * screens follow the library's UiState; only the buttons it offers are shown.
 */
export const NearbyLobby: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const t = useT();
  const ui = useNetGameStore((s) => s.ui);
  const inGame = useNetGameStore((s) => s.inGame);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [name, setName] = useState(loadName);
  const [editingName, setEditingName] = useState(false);

  useEffect(() => {
    let alive = true;
    Proximity.isSupported()
      .then(async ({ supported }) => {
        if (!alive) return;
        setSupported(supported);
        if (supported) await useNetGameStore.getState().open(loadName() || undefined);
      })
      .catch(() => alive && setSupported(false));
    return () => {
      alive = false;
      useNetGameStore.getState().close();
    };
  }, []);

  const submitName = async (n: string) => {
    const trimmed = n.trim();
    if (!trimmed || utf8Bytes(trimmed) > MAX_NAME_BYTES) return;
    saveName(trimmed);
    setName(trimmed);
    setEditingName(false);
    await Proximity.start({ displayName: trimmed });
  };

  if (inGame) {
    return (
      <GameBoard
        mode="net"
        onHome={async () => {
          await useNetGameStore.getState().leave();
          useNetGameStore.getState().dismissGame();
        }}
      />
    );
  }

  const screen = ui?.screen;
  const needsName = screen?.type === 'NeedsName' || editingName;

  return (
    <div className="app-screen relative text-sand flex flex-col px-5 py-6 gap-6">
      <header className="flex items-center justify-between gap-3">
        <button onClick={onBack} className="px-4 py-2 rounded-2xl bg-bark border border-clay/50 text-oat font-bold active:scale-95">
          {t.back}
        </button>
        <LangToggle />
      </header>

      <h1 className="font-display text-4xl text-center">{t.nearby.title}</h1>

      <main className="flex-1 flex flex-col justify-center gap-4 max-w-sm w-full mx-auto">
        {supported === false ? (
          <p className="parchment p-5 text-center">{t.nearby.unsupported}</p>
        ) : !screen ? null : needsName ? (
          <NameForm initial={name} onSubmit={submitName} onCancel={editingName ? () => setEditingName(false) : undefined} />
        ) : (
          <ScreenView screen={screen} actions={ui.actions} name={name} onEditName={() => setEditingName(true)} />
        )}
      </main>
    </div>
  );
};

const NameForm: React.FC<{ initial: string; onSubmit: (n: string) => void; onCancel?: () => void }> = ({
  initial,
  onSubmit,
  onCancel,
}) => {
  const t = useT();
  const [value, setValue] = useState(initial);
  const tooLong = utf8Bytes(value.trim()) > MAX_NAME_BYTES;
  return (
    <form
      className="parchment p-5 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
      }}
    >
      <label className="font-bold" htmlFor="nearby-name">
        {t.nearby.nameLabel}
      </label>
      <input
        id="nearby-name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t.nearby.namePlaceholder}
        autoFocus
        className="px-3 py-2 rounded-xl bg-sand border border-clay text-ground"
      />
      {tooLong && <p className="text-sm text-terracotta">{t.nearby.nameTooLong}</p>}
      <div className="flex gap-3">
        {onCancel && (
          <button type="button" onClick={onCancel} className={secondary}>
            {t.nearby.cancel}
          </button>
        )}
        <button type="submit" disabled={!value.trim() || tooLong} className={primary}>
          {t.nearby.nameOk}
        </button>
      </div>
    </form>
  );
};

const dispatch = (opts: Parameters<typeof Proximity.dispatch>[0]) => {
  Proximity.dispatch(opts).catch(() => undefined);
};

const ScreenView: React.FC<{ screen: ScreenJson; actions: string[]; name: string; onEditName: () => void }> = ({
  screen,
  actions,
  name,
  onEditName,
}) => {
  const t = useT();
  const [code, setCode] = useState('');
  const can = (a: string) => actions.includes(a);
  const cancelButton = can('Cancel') && (
    <button onClick={() => dispatch({ type: 'Cancel' })} className={secondary}>
      {t.nearby.cancel}
    </button>
  );

  switch (screen.type) {
    case 'NeedsName':
      return null;

    case 'RadioProblem':
      return (
        <div className="parchment p-5 flex flex-col gap-4 text-center">
          <p>{t.nearby.radio[screen.status]}</p>
          {screen.status === 'BluetoothOff' && (
            <button onClick={() => dispatch({ type: 'TurnOnBluetooth' })} className={primary}>
              {t.nearby.turnOnBluetooth}
            </button>
          )}
          {screen.status === 'PermissionNeeded' && (
            <button
              onClick={() => Proximity.requestPermissions({ permissions: ['nearby'] }).catch(() => undefined)}
              className={primary}
            >
              {t.nearby.allow}
            </button>
          )}
          {(screen.status === 'PermissionDeniedForever' || screen.status === 'BackgroundRestricted') && (
            <button onClick={() => dispatch({ type: 'OpenSettings' })} className={primary}>
              {t.nearby.openSettings}
            </button>
          )}
        </div>
      );

    case 'Home':
      return (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-oat">
            <span>
              {t.nearby.nameLabel}: <b className="text-sand">{name}</b>
            </span>
            <button onClick={onEditName} className="underline underline-offset-4 decoration-clay">
              {t.nearby.changeName}
            </button>
          </div>
          <div className="parchment p-5 flex flex-col gap-3 text-center">
            <p className="font-bold">{t.nearby.bumpHint}</p>
            <button onClick={() => dispatch({ type: 'Bump' })} className={primary}>
              {t.nearby.bumpButton}
            </button>
            <p className="text-xs text-bark/80">{t.nearby.bumpButtonHint}</p>
          </div>
          {screen.canCreateRoom && can('CreateRoom') && (
            <button onClick={() => dispatch({ type: 'CreateRoom' })} className={secondary}>
              {t.nearby.createRoom}
            </button>
          )}
          {can('EnterCode') && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 6) dispatch({ type: 'JoinWithCode', code });
              }}
            >
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                placeholder={t.nearby.codePlaceholder}
                aria-label={t.nearby.joinWithCode}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-sand border border-clay text-ground font-num tracking-widest"
              />
              <button type="submit" disabled={code.length !== 6} className="px-4 rounded-2xl font-bold bg-bark border border-clay/50 disabled:opacity-40">
                {t.nearby.join}
              </button>
            </form>
          )}
        </div>
      );

    case 'Searching':
    case 'Joining':
      return (
        <div className="flex flex-col gap-4 text-center">
          <p className="animate-pulse">{screen.type === 'Searching' ? t.nearby.searching : t.nearby.joining}</p>
          {cancelButton}
        </div>
      );

    case 'ManualPick':
      return (
        <div className="flex flex-col gap-3">
          <p className="font-bold text-center">{t.nearby.pickTitle}</p>
          {screen.candidates.map((c) => (
            <button key={c.index} onClick={() => dispatch({ type: 'Pick', index: c.index })} className={secondary}>
              {t.nearby.proximity[c.proximity]} · <span className="font-num">{c.rssi} dBm</span>
            </button>
          ))}
          {cancelButton}
        </div>
      );

    case 'Confirm':
      return (
        <div className="parchment p-5 flex flex-col gap-3 text-center">
          <p className="font-bold">{t.nearby.confirmTitle}</p>
          <p className="text-2xl font-bold">{screen.peerName}</p>
          <p className="font-num text-6xl tracking-[0.2em] text-moss">{screen.sas}</p>
          <p className="text-sm text-bark/80">{t.nearby.confirmHint}</p>
          <p className="text-xs font-num text-bark/70">{Math.ceil(screen.remainingMs / 1000)}s</p>
          {screen.waitingForPeer ? (
            <p className="animate-pulse">{t.nearby.waitingForPeer}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => dispatch({ type: 'Decline' })} className="py-3 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95">
                {t.nearby.decline}
              </button>
              <button onClick={() => dispatch({ type: 'Accept' })} className="py-3 rounded-2xl font-bold bg-moss text-sand shadow-rest active:scale-95">
                {t.nearby.accept}
              </button>
            </div>
          )}
        </div>
      );

    case 'CodeWaiting':
      return (
        <div className="parchment p-5 flex flex-col gap-3 text-center">
          {screen.sas && <p className="font-num text-6xl tracking-[0.2em] text-moss">{screen.sas}</p>}
          <p className="text-sm">{t.nearby.codeWaiting}</p>
          {cancelButton}
        </div>
      );

    case 'InSession':
      // The board takes over once the referee's first game view arrives; until then the
      // host waits for the guest (and can let a code join in).
      return (
        <div className="flex flex-col gap-4 text-center">
          <p className="animate-pulse">{t.nearby.waitingRoom}</p>
          {screen.isHost && screen.sessionCode && (
            <div className="parchment p-5">
              <p className="text-sm text-bark/80">{t.nearby.sessionCode}</p>
              <p className="font-num text-5xl tracking-[0.2em]">{screen.sessionCode}</p>
            </div>
          )}
          {screen.pendingCodeJoins.map((j) => (
            <div key={j.id} className="parchment p-4 flex flex-col gap-2">
              <p className="font-bold">{t.nearby.codeJoinRequest(j.displayName)}</p>
              <p className="font-num text-4xl tracking-[0.2em] text-moss">{j.sas}</p>
              <p className="text-xs text-bark/80">{t.nearby.codeJoinHint}</p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => dispatch({ type: 'AnswerCodeJoin', id: j.id, accept: false })}
                  className="py-2 rounded-2xl font-bold bg-oat/60 border border-clay active:scale-95"
                >
                  {t.nearby.decline}
                </button>
                <button
                  onClick={() => dispatch({ type: 'AnswerCodeJoin', id: j.id, accept: true })}
                  className="py-2 rounded-2xl font-bold bg-moss text-sand active:scale-95"
                >
                  {t.nearby.accept}
                </button>
              </div>
            </div>
          ))}
          <button onClick={() => dispatch({ type: 'Leave' })} className={secondary}>
            {t.nearby.cancel}
          </button>
        </div>
      );

    case 'Failed':
      return (
        <div className="parchment p-5 flex flex-col gap-3 text-center">
          <p>{t.nearby.failed[screen.reason] ?? t.nearby.failed.Internal}</p>
          {can('Retry') && (
            <button onClick={() => dispatch({ type: 'Retry' })} className={primary}>
              {t.nearby.retry}
            </button>
          )}
          {cancelButton}
        </div>
      );
  }
};
