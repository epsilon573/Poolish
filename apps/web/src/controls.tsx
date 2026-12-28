import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { MAX_TIP_OFFSET } from '@poolish/physics';
import { TURN_MS } from '@poolish/protocol';
import { groupOf, type MatchState, type Player } from '@poolish/rules';
import { ballColour } from './ballMesh';
import { playerName, type Hud, type PoolGame } from './game';
import type { OnlineStatus } from './online';

export function BallIcon({ id, down = false }: { id: number; down?: boolean }) {
  const colour = `#${ballColour(id).toString(16).padStart(6, '0')}`;
  const background =
    id > 8 ? `linear-gradient(#f6f1e4 22%, ${colour} 22% 78%, #f6f1e4 78%)` : colour;
  return (
    <li className={down ? 'down' : ''} style={{ background }}>
      <span>{id}</span>
    </li>
  );
}

const GROUPS = { solids: [1, 2, 3, 4, 5, 6, 7], stripes: [9, 10, 11, 12, 13, 14, 15] };

export function PlayerPanel({
  player,
  match,
  potted,
  online,
  shooting,
}: {
  player: Player;
  match: MatchState;
  potted: number[];
  /** Null when both players share this screen. */
  online: OnlineStatus | null;
  shooting: boolean;
}) {
  const active = match.winner === null && match.turn === player;
  const group = match.groups?.[player];
  const left = group ? 7 - potted.filter((id) => groupOf(id) === group).length : 0;
  return (
    <div className={`player ${active ? 'active' : ''}`} aria-current={active}>
      <strong>{online?.seat === player ? 'You' : playerName(player)}</strong>
      {online && active && shooting && <TurnTimer endsAt={online.turnEndsAt} />}
      {!group && <span>Open table</span>}
      {group && left > 0 && (
        <ol className="balls" aria-label={`${group}, ${left} left`}>
          {GROUPS[group].map((id) => (
            <BallIcon key={id} id={id} down={potted.includes(id)} />
          ))}
        </ol>
      )}
      {group && left === 0 && (
        <ol className="balls" aria-label="On the 8 ball">
          <BallIcon id={8} down={potted.includes(8)} />
        </ol>
      )}
    </div>
  );
}

/** Counts down, with a bar along the bottom of the panel. */
function TurnTimer({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, []);
  const left = Math.min(TURN_MS, Math.max(0, endsAt - now));
  const seconds = Math.ceil(left / 1000);
  return (
    <span className={`timer ${seconds <= 10 ? 'late' : ''}`} role="timer">
      {seconds}s
      <i style={{ transform: `scaleX(${left / TURN_MS})` }} />
    </span>
  );
}

/** Asks for a second press when a game in progress would be lost. */
export function ConfirmButton({
  ask,
  question = 'End this game?',
  onConfirm,
  children,
}: {
  ask: boolean;
  question?: string;
  onConfirm: () => void;
  children: string;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      className={asking ? 'asking' : ''}
      onBlur={() => setAsking(false)}
      onClick={(e) => {
        e.currentTarget.focus(); // Safari doesn't focus buttons, and blur cancels
        if (ask && !asking) return setAsking(true);
        setAsking(false);
        onConfirm();
      }}
    >
      {asking ? question : children}
    </button>
  );
}

interface ControlProps {
  game: PoolGame;
  hud: Hud;
}

/** Pull down to draw the cue back; let go to shoot. */
export function PowerSlider({ game, hud }: ControlProps) {
  const pulling = useRef(false);
  const pull = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    game.setPower((e.clientY - box.top - 24) / (box.height - 48));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') game.setPower(hud.power + 0.05);
    else if (e.key === 'ArrowUp') game.setPower(hud.power - 0.05);
    else if (e.key === 'Enter' || e.key === ' ') game.shoot();
    else return;
    e.preventDefault();
  };
  return (
    <div
      className="power"
      role="slider"
      tabIndex={0}
      aria-label="Shot power. Down arrow adds power, Enter shoots."
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(hud.power * 100)}
      aria-disabled={!game.ready}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (!game.ready) return;
        pulling.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        pull(e);
      }}
      onPointerMove={(e) => pulling.current && pull(e)}
      onPointerUp={() => {
        if (pulling.current) game.shoot();
        pulling.current = false;
      }}
      onPointerCancel={() => {
        pulling.current = false;
        game.setPower(0);
      }}
    >
      <div className="fill" style={{ height: `${hud.power * 100}%` }} />
      <div className="grip" style={{ top: `calc(${hud.power} * (100% - 48px))` }} />
    </div>
  );
}

/** Choose where the tip strikes the cue ball. */
export function SpinPicker({ game, hud }: ControlProps) {
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const side = ((e.clientX - box.left) / box.width) * 2 - 1;
    const top = 1 - ((e.clientY - box.top) / box.height) * 2;
    game.setSpin(side, top);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = MAX_TIP_OFFSET / 5;
    const moves: Record<string, [number, number]> = {
      w: [0, step],
      s: [0, -step],
      a: [-step, 0],
      d: [step, 0],
    };
    const move = moves[e.key.toLowerCase()];
    if (move) game.setSpin(hud.side + move[0], hud.top + move[1]);
  };
  const names = [
    hud.top > 0.02 ? 'follow' : hud.top < -0.02 ? 'draw' : '',
    hud.side > 0.02 ? 'right' : hud.side < -0.02 ? 'left' : '',
  ].filter(Boolean);
  const name = names.join(' ') || 'centre';
  return (
    <div className="spin">
      <div
        className="cueball"
        role="group"
        tabIndex={0}
        aria-label={`Spin: ${name}. Use W, A, S and D to change it.`}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={pick}
      >
        <i style={{ left: `${50 + hud.side * 50}%`, top: `${50 - hud.top * 50}%` }} />
      </div>
      <span>{name}</span>
      <button type="button" disabled={name === 'centre'} onClick={() => game.setSpin(0, 0)}>
        Centre
      </button>
    </div>
  );
}
