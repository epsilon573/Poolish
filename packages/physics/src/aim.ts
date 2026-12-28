import { R } from './constants';
import type { Ball, Vec2 } from './ball';
import { firstObstacle, timeToMeet, type Path } from './detect';
import type { Table } from './table';

export interface AimPreview {
  /** Where the cue ball's centre will be at first contact. */
  contact: Vec2;
  /** Set when the first contact is a ball. */
  hit?: {
    ball: number;
    /** Unit direction the struck ball leaves in, ignoring throw. */
    objectDir: Vec2;
    /** Direction of a stunned cue ball; its length is the share of speed kept. */
    cueDir: Vec2;
  };
}

/** Straight-line preview of a shot, for drawing the aiming guide. */
export function previewAim(
  table: Table,
  balls: readonly Ball[],
  from: Vec2,
  angle: number,
  cueId = 0,
): AimPreview {
  const dir = { x: Math.cos(angle), y: Math.sin(angle) };
  const none = { x: 0, y: 0 };
  const path: Path = { p: from, v: dir, a: none }; // 1 m/s, so time is distance
  let t = firstObstacle(table, path, 4)?.t ?? 4;
  let hit: Ball | undefined;
  for (const b of balls) {
    if (b.id === cueId || b.motion === 'pocketed') continue;
    const s = timeToMeet(path, { p: b.p, v: none, a: none }, 2 * R, t);
    if (s !== null) {
      t = s;
      hit = b;
    }
  }
  const contact = { x: from.x + dir.x * t, y: from.y + dir.y * t };
  if (!hit) return { contact };
  const n = { x: (hit.p.x - contact.x) / (2 * R), y: (hit.p.y - contact.y) / (2 * R) };
  const along = dir.x * n.x + dir.y * n.y;
  return {
    contact,
    hit: {
      ball: hit.id,
      objectDir: n,
      cueDir: { x: dir.x - along * n.x, y: dir.y - along * n.y },
    },
  };
}
