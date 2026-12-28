import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { otherPlayer } from '@poolish/rules';
import { playerName, type Hud } from './game';
import { inviteLink, type OnlineGame, type OnlineStatus } from './online';

/** A message over the table. */
export function Card({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

interface OnlineCardProps {
  game: OnlineGame;
  hud: Hud;
  status: OnlineStatus;
  onLeave: () => void;
}

/** Whatever an online match needs to say over the table, if anything. */
export function OnlineCard({ game, hud, status, onLeave }: OnlineCardProps) {
  if (status.lost) {
    return (
      <Card title="Connection lost">
        <p>This match is no longer available.</p>
        <button type="button" autoFocus onClick={onLeave}>
          Play on this screen
        </button>
      </Card>
    );
  }
  if (!status.connected) {
    return (
      <Card title="Reconnecting…">
        <p>Your seat is held for a minute.</p>
      </Card>
    );
  }
  if (status.turnEndsAt === 0) return <Invite matchId={status.matchId} />;
  if (hud.match?.winner == null) return null;

  const { seat, present, rematch } = status;
  const them = otherPlayer(seat);
  return (
    <Card title={hud.match.winner === seat ? 'You win' : 'You lose'}>
      <p>{hud.message}</p>
      {!present[them] ? (
        <button type="button" autoFocus onClick={onLeave}>
          Back to the table
        </button>
      ) : rematch[seat] ? (
        <p>Waiting for {playerName(them)} to accept a rematch.</p>
      ) : (
        <button type="button" autoFocus onClick={() => game.askForRematch()}>
          {rematch[them] ? 'Accept rematch' : 'Rematch'}
        </button>
      )}
    </Card>
  );
}

function Invite({ matchId }: { matchId: string }) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const copy = async () => {
    input.current!.select();
    try {
      await navigator.clipboard.writeText(input.current!.value);
      setCopied(true);
    } catch {
      // Not allowed here; the link is selected, ready to copy by hand.
    }
  };
  return (
    <Card title="Invite a friend">
      <p>Send them this link. The match starts when they open it.</p>
      <input
        ref={input}
        readOnly
        value={inviteLink(matchId)}
        aria-label="Invite link"
        onFocus={(e) => e.currentTarget.select()}
      />
      <button type="button" autoFocus onClick={copy}>
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </Card>
  );
}
