import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { R, type Vec2 } from '@poolish/physics';
import { BallMesh } from './ballMesh';
import { STRIKE_TIME } from '@poolish/protocol';
import type { PoolGame } from './game';

/** Drawing units are millimetres with y up, so curves tessellate smoothly. */
const MM = 1000;
const RAIL = 0.062;
const FRAME = 0.15;
const DROP_TIME = 0.16;
/** Pixels kept clear for the controls. The canvas runs under them so the cue isn't cut off. */
const INSET = { left: 68, right: 108, top: 58, bottom: 44 };

const CLOTH = 0x1d6b6a;
const CUSHION = 0x15504f;
const WOOD = 0x4a2b1c;
const WOOD_EDGE = 0x2c1910;
const SIGHT = 0xe9dcc0;

function softDisc(): Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const fill = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size / 2);
  fill.addColorStop(0, 'rgba(0,0,0,0.55)');
  fill.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

/** Draws the game and turns pointer input on the table into game calls. */
export class TableView {
  private app = new Application();
  private world = new Container();
  private guide = new Graphics();
  private stick = new Graphics();
  private balls: { ball: BallMesh; shadow: Sprite }[] = [];
  private ready: Promise<void>;
  private destroyed = false;
  private removeInput = () => {};

  constructor(
    private host: HTMLElement,
    private game: PoolGame,
  ) {
    this.ready = this.start();
  }

  private async start(): Promise<void> {
    await this.app.init({
      resizeTo: this.host,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio, 2),
      preference: 'webgl',
    });
    if (this.destroyed) return;
    this.host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.world.addChild(this.drawTable());

    const shadowTexture = softDisc();
    const shadows = new Container();
    const meshes = new Container();
    for (let id = 0; id < 16; id++) {
      const shadow = new Sprite(shadowTexture);
      shadow.anchor.set(0.5);
      shadow.setSize(R * MM * 3);
      const ball = new BallMesh(id, R * MM);
      shadows.addChild(shadow);
      meshes.addChild(ball.mesh);
      this.balls.push({ ball, shadow });
    }
    this.drawStick();
    this.world.addChild(shadows, this.guide, meshes, this.stick);
    this.removeInput = this.listen(this.app.canvas);
    // Real elapsed time: after a slow frame, playback catches up instead of lagging.
    this.app.ticker.add((t) => this.frame(t.elapsedMS / 1000));
  }

  destroy(): void {
    this.destroyed = true;
    this.removeInput();
    void this.ready.then(() => this.app.destroy(true, { children: true }));
  }

  private drawTable(): Graphics {
    const { table } = this.game;
    const W = table.width * MM;
    const H = table.height * MM;
    const f = FRAME * MM;
    const r = RAIL * MM;
    const g = new Graphics();
    g.roundRect(-f, -f, W + 2 * f, H + 2 * f, 70).fill(WOOD).stroke({ color: WOOD_EDGE, width: 10 });
    g.rect(-r, -r, W + 2 * r, H + 2 * r).fill(CLOTH);

    // Head string and foot spot.
    g.moveTo(table.headSpot.x * MM, 0).lineTo(table.headSpot.x * MM, H);
    g.stroke({ color: 0xffffff, alpha: 0.12, width: 3 });
    g.circle(table.footSpot.x * MM, table.footSpot.y * MM, 6).fill({ color: 0xffffff, alpha: 0.25 });

    // Cushions come in threes: facing, nose, facing.
    for (let i = 0; i < table.cushions.length; i += 3) {
      const [c1, c2, c3] = table.cushions.slice(i, i + 3);
      const points = [c1!.a, c2!.a, c2!.b, c3!.b].flatMap((p) => [p.x * MM, p.y * MM]);
      g.poly(points).fill(CUSHION);
      g.moveTo(c2!.a.x * MM, c2!.a.y * MM).lineTo(c2!.b.x * MM, c2!.b.y * MM);
      g.stroke({ color: 0x2c8a87, width: 4 });
    }
    // Pockets go on last, hiding where the cushion facings end.
    for (const p of table.pockets) {
      g.circle(p.c.x * MM, p.c.y * MM, p.r * MM + 14).fill(WOOD_EDGE);
      g.circle(p.c.x * MM, p.c.y * MM, p.r * MM + 6).fill(0x070707);
    }
    // Sights: eighths of the long rails, quarters of the short ones.
    const mid = (r + f) / 2;
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      for (const y of [-mid, H + mid]) g.circle((W * i) / 8, y, 7).fill(SIGHT);
    }
    for (let i = 1; i < 4; i++) {
      for (const x of [-mid, W + mid]) g.circle(x, (H * i) / 4, 7).fill(SIGHT);
    }
    return g;
  }

  /** Drawn pointing along +x with the tip at the origin. */
  private drawStick(): void {
    const g = this.stick;
    const part = (from: number, to: number, w1: number, w2: number, color: number) =>
      g.poly([-from, -w1, -from, w1, -to, w2, -to, -w2]).fill(color);
    part(0, 12, 6, 6, 0x3b78a8);
    part(12, 40, 6, 6.5, 0xf4efe2);
    part(40, 900, 6.5, 11, 0xd9b077);
    part(900, 1400, 11, 15, 0x2a1712);
  }

  private frame(dt: number): void {
    const { game, app, world } = this;
    const { table } = game;
    game.tick(dt);

    const full = { w: (table.width + 2 * FRAME) * MM, h: (table.height + 2 * FRAME) * MM };
    const room = {
      w: app.screen.width - INSET.left - INSET.right,
      h: app.screen.height - INSET.top - INSET.bottom,
    };
    const s = Math.max(0.01, Math.min(room.w / full.w, room.h / full.h));
    world.scale.set(s, -s);
    world.position.set(
      INSET.left + room.w / 2 - (table.width * MM * s) / 2,
      INSET.top + room.h / 2 + (table.height * MM * s) / 2,
    );

    for (const b of game.balls) {
      const { ball, shadow } = this.balls[b.id]!;
      let { x, y } = b.p;
      let left = 1;
      if (b.motion === 'pocketed') {
        const drop = game.drop(b.id);
        left = drop ? Math.max(0, 1 - drop.age / DROP_TIME) : 0;
        if (drop) {
          const c = table.pockets[drop.pocket]!.c;
          x = c.x + (x - c.x) * left;
          y = c.y + (y - c.y) * left;
        }
      } else {
        ball.spin(b.w, dt);
      }
      ball.mesh.visible = left > 0;
      ball.mesh.position.set(x * MM, y * MM);
      ball.mesh.scale.set(0.7 + 0.3 * left);
      ball.fade = left;
      shadow.visible = b.motion !== 'pocketed';
      shadow.position.set(x * MM + 7, y * MM - 9);
    }
    this.drawGuide();
  }

  private drawGuide(): void {
    const { game, guide, stick } = this;
    const { phase, power, side } = game.hud;
    guide.clear();
    stick.visible = game.showsCue;
    if (!stick.visible) return;

    const p = game.cue.p;
    const dir = { x: Math.cos(game.angle), y: Math.sin(game.angle) };
    const pull = 0.012 + power * 0.28;
    const back = phase === 'striking' ? pull * Math.max(0, 1 - game.clock / STRIKE_TIME) : pull;
    const behind = R + back;
    stick.position.set(
      (p.x - dir.x * behind + dir.y * side * R) * MM,
      (p.y - dir.y * behind - dir.x * side * R) * MM,
    );
    stick.rotation = game.angle;
    if (phase === 'striking') return;

    if (game.inHand && game.hud.match) {
      guide.circle(p.x * MM, p.y * MM, R * MM * 1.55);
      guide.stroke({ color: 0xe8b04a, alpha: 0.9, width: 5 });
    }

    const { contact, hit } = game.preview();
    const illegal = hit !== undefined && !game.isTarget(hit.ball);
    const line = (from: Vec2, d: Vec2, length: number, alpha: number) => {
      guide.moveTo(from.x * MM, from.y * MM);
      guide.lineTo((from.x + d.x * length) * MM, (from.y + d.y * length) * MM);
      guide.stroke({ color: 0xffffff, alpha, width: 4 });
    };
    const distance = Math.hypot(contact.x - p.x, contact.y - p.y);
    if (distance > 2 * R) {
      line({ x: p.x + dir.x * R, y: p.y + dir.y * R }, dir, distance - 2 * R, 0.6);
    }
    guide.circle(contact.x * MM, contact.y * MM, R * MM - 2);
    guide.stroke({ color: illegal ? 0xff6a55 : 0xffffff, alpha: 0.95, width: illegal ? 6 : 4 });
    if (illegal) {
      // Crossed out: hitting this ball first would be a foul.
      const k = R * MM * 0.6;
      const [x, y] = [contact.x * MM, contact.y * MM];
      guide.moveTo(x - k, y - k).lineTo(x + k, y + k);
      guide.moveTo(x - k, y + k).lineTo(x + k, y - k);
      guide.stroke({ color: 0xff6a55, width: 6 });
    } else if (hit) {
      const target = game.balls[hit.ball]!.p;
      const rim = { x: target.x + hit.objectDir.x * R, y: target.y + hit.objectDir.y * R };
      const cueShare = Math.hypot(hit.cueDir.x, hit.cueDir.y);
      line(rim, hit.objectDir, 0.24 * Math.sqrt(Math.max(0, 1 - cueShare ** 2)), 0.85);
      if (cueShare > 0.05) {
        const unit = { x: hit.cueDir.x / cueShare, y: hit.cueDir.y / cueShare };
        const edge = { x: contact.x + unit.x * R, y: contact.y + unit.y * R };
        line(edge, unit, 0.16 * cueShare, 0.5);
      }
    }
  }

  private listen(canvas: HTMLCanvasElement): () => void {
    const stop = new AbortController();
    const { signal } = stop;
    let dragging: 'aim' | 'cue' | null = null;
    const toTable = (e: PointerEvent): Vec2 => {
      const box = canvas.getBoundingClientRect();
      const q = this.world.toLocal({ x: e.clientX - box.left, y: e.clientY - box.top });
      return { x: q.x / MM, y: q.y / MM };
    };
    const onCue = (p: Vec2) => {
      const c = this.game.cue.p;
      return Math.hypot(p.x - c.x, p.y - c.y) < 1.5 * R;
    };
    const apply = (p: Vec2) => {
      if (dragging === 'cue') this.game.moveCueBall(p);
      else if (dragging === 'aim') this.game.aimAt(p);
    };
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        const p = toTable(e);
        dragging = this.game.inHand && onCue(p) ? 'cue' : 'aim';
        canvas.setPointerCapture(e.pointerId);
        apply(p);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const p = toTable(e);
        apply(p);
        const grab = this.game.inHand && (dragging === 'cue' || onCue(p));
        canvas.style.cursor = !this.game.ready ? 'default' : grab ? 'grab' : 'crosshair';
      },
      { signal },
    );
    for (const type of ['pointerup', 'pointercancel'] as const) {
      canvas.addEventListener(type, () => (dragging = null), { signal });
    }
    return () => stop.abort();
  }
}
