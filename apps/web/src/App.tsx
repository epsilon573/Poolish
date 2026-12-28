import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { otherPlayer } from '@poolish/rules';
import { Card, OnlineCard } from './cards';
import { BallIcon, ConfirmButton, PlayerPanel, PowerSlider, SpinPicker } from './controls';
import { PoolGame, playerName, type Hud, type Mode } from './game';
import {
  OnlineGame,
  createMatch,
  inviteLink,
  matchInUrl,
  openMatch,
  type OnlineStatus,
} from './online';
import { TableView } from './view';

const newSeed = () => Math.floor(Math.random() * 2 ** 32);
const DEGREE = Math.PI / 180;

/** Chooses which game is on: on this screen, or online. */
export function App() {
  const [game, setGame] = useState<PoolGame>(() => new PoolGame(newSeed()));
  const [entry, setEntry] = useState<'joining' | 'failed' | null>(null);

  const play = (next: PoolGame) => {
    const url = next instanceof OnlineGame ? inviteLink(next.status.matchId) : location.pathname;
    history.replaceState(null, '', url);
    setEntry(null);
    setGame(next);
  };
  const enter = (open: () => Promise<OnlineGame>) => {
    setEntry('joining');
    open().then(play, (error: unknown) => {
      console.warn('Could not open the match', error);
      setEntry('failed');
    });
  };
  const startLocal = (mode: Mode) => {
    if (game instanceof OnlineGame) game.leave();
    play(new PoolGame(newSeed(), mode));
  };

  const opened = useRef(false);
  useEffect(() => {
    const id = matchInUrl();
    if (!id || opened.current) return;
    opened.current = true; // effects run twice in development; join only once
    enter(() => openMatch(id));
  }, []);

  let overlay: ReactNode = null;
  if (entry === 'joining') overlay = <Card title="Connecting…" />;
  if (entry === 'failed') {
    overlay = (
      <Card title="Can't open this match">
        <p>It may be full or finished, or the game server may be down.</p>
        <button type="button" autoFocus onClick={() => enter(createMatch)}>
          Start a new match
        </button>
        <button type="button" onClick={() => startLocal('match')}>
          Play on this screen
        </button>
      </Card>
    );
  }
  return (
    <Table
      game={game}
      overlay={overlay}
      startLocal={startLocal}
      restart={(mode) => game.start(mode, newSeed())}
      startOnline={() => enter(createMatch)}
    />
  );
}

interface TableProps {
  game: PoolGame;
  /** Shown over the table instead of the game's own cards. */
  overlay: ReactNode;
  startLocal: (mode: Mode) => void;
  /** Racks up again in the same local game, so the break alternates. */
  restart: (mode: Mode) => void;
  startOnline: () => void;
}

const noSubscription = () => () => {};
const noStatus = () => null;

function Table({ game, overlay, startLocal, restart, startOnline }: TableProps) {
  const hud = useSyncExternalStore(game.subscribe, game.getHud);
  const online = game instanceof OnlineGame ? game : null;
  const status = useSyncExternalStore(
    online?.subscribeStatus ?? noSubscription,
    online?.getStatus ?? noStatus,
  );
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const view = new TableView(host.current!, game);
    return () => view.destroy();
  }, [game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      const step = e.shiftKey ? 1 : 0.1;
      game.turn((e.key === 'ArrowLeft' ? step : -step) * DEGREE);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const { match } = hud;
  const over = match !== null && match.winner !== null;
  const started = status ? status.turnEndsAt > 0 : match !== null && !match.breaking;
  const underway = started && !over;

  let card = overlay;
  if (!card && online && status) {
    card = (
      <OnlineCard game={online} hud={hud} status={status} onLeave={() => startLocal('match')} />
    );
  } else if (!card && over) {
    card = (
      <Card title={`${playerName(match.winner!)} wins`}>
        <p>{hud.message}</p>
        <button type="button" autoFocus onClick={() => restart('match')}>
          Play again
        </button>
      </Card>
    );
  }

  return (
    <div className="app">
      <div className="table" ref={host} />
      <header>
        <h1>Poolish</h1>
        {match ? (
          ([0, 1] as const).map((player) => (
            <PlayerPanel
              key={player}
              player={player}
              match={match}
              potted={hud.potted}
              online={started ? status : null}
              shooting={hud.phase === 'aiming'}
            />
          ))
        ) : (
          <ol className="balls grow" aria-label={`${hud.potted.length} of 15 balls potted`}>
            {hud.potted.map((id) => (
              <BallIcon key={id} id={id} />
            ))}
          </ol>
        )}
        {status ? (
          <ConfirmButton
            ask={underway}
            question="Leave and lose?"
            onConfirm={() => startLocal('match')}
          >
            Leave
          </ConfirmButton>
        ) : (
          <>
            <ConfirmButton ask={underway} onConfirm={() => restart(match ? 'match' : 'practice')}>
              New game
            </ConfirmButton>
            <ConfirmButton ask={underway} onConfirm={() => restart(match ? 'practice' : 'match')}>
              {match ? 'Practise' : 'Two players'}
            </ConfirmButton>
            <ConfirmButton ask={underway} onConfirm={startOnline}>
              Play online
            </ConfirmButton>
          </>
        )}
      </header>
      <main>
        <PowerSlider game={game} hud={hud} />
        <SpinPicker game={game} hud={hud} />
      </main>
      {card}
      <footer role="status" className={hud.foul ? 'foul' : ''}>
        {footer(hud, status)}
      </footer>
    </div>
  );
}

const HELP =
  'Drag on the table to aim, then pull the power bar down and let go. ← → fine-tune the aim.';

function footer(hud: Hud, status: OnlineStatus | null): string {
  if (!status || !hud.match) return hud.message || HELP;
  if (status.turnEndsAt === 0 || hud.match.winner !== null) return hud.message;
  const them = otherPlayer(status.seat);
  if (!status.present[them]) {
    return `${playerName(them)} lost connection and has a minute to come back.`;
  }
  const mine = hud.phase === 'aiming' && hud.match.turn === status.seat;
  return mine ? `${hud.message} Your turn.` : hud.message;
}
