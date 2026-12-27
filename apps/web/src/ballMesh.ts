import { Mesh, MeshGeometry, Shader, Texture } from 'pixi.js';

export type Quat = [x: number, y: number, z: number, w: number];

const COLOURS = [
  0xf6f1e4, 0xf2b705, 0x1f4fa8, 0xd1332e, 0x5b2f86, 0xe8701a, 0x14754a, 0x7d1f2b, 0x17171a,
];
export const ballColour = (id: number): number => COLOURS[id > 8 ? id - 8 : id]!;

const CELL = 128;

/** Numbers 0 to 15 side by side; the shader wraps them onto the balls. */
function numberTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 16;
  canvas.height = CELL;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.font = `700 ${CELL * 0.6}px Helvetica, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let id = 1; id < 16; id++) {
    g.fillText(String(id), CELL * (id + 0.5), CELL * 0.54, CELL * 0.72);
  }
  return Texture.from(canvas);
}

const vertex = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vAt;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vAt = aUV * 2.0 - 1.0;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

// Draws a lit sphere. The number axis is the ball's own x axis, and a stripe
// runs around its equator (z = 0), so both turn with the ball.
const fragment = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 finalColor;
uniform vec4 uTurn;
uniform vec3 uPaint;
uniform float uId;
uniform float uFade;
uniform sampler2D uNumbers;

const vec3 IVORY = vec3(0.965, 0.945, 0.895);

void main() {
  float r = length(vAt);
  float px = fwidth(r);
  float cover = 1.0 - smoothstep(1.0 - px, 1.0, r);
  if (cover <= 0.0) discard;
  vec3 n = vec3(vAt, sqrt(max(0.0, 1.0 - r * r)));
  vec3 q = -uTurn.xyz;
  vec3 o = n + 2.0 * cross(q, cross(q, n) + uTurn.w * n);

  vec3 paint = uPaint;
  if (uId > 8.5) paint = mix(uPaint, IVORY, smoothstep(0.52 - px, 0.52 + px, abs(o.z)));
  if (uId < 0.5) {
    // Six dots on the cue ball make its spin visible.
    float pole = max(abs(o.x), max(abs(o.y), abs(o.z)));
    paint = mix(IVORY, vec3(0.75, 0.13, 0.12), smoothstep(0.988 - px * 0.2, 0.988 + px * 0.2, pole));
  } else {
    float d = length(o.yz);
    paint = mix(IVORY, paint, smoothstep(0.46 - px, 0.46 + px, d));
    if (d < 0.44) {
      vec2 at = vec2(o.y * sign(o.x), -o.z) / 0.88 + 0.5;
      float ink = texture(uNumbers, vec2((uId + at.x) / 16.0, at.y)).a;
      paint = mix(paint, vec3(0.09), ink);
    }
  }

  vec3 light = normalize(vec3(-0.35, 0.45, 0.82));
  float diffuse = 0.42 + 0.66 * max(0.0, dot(n, light));
  float rim = 1.0 - 0.45 * pow(1.0 - n.z, 2.0);
  float shine = pow(max(0.0, reflect(-light, n).z), 42.0) * 0.75;
  vec3 c = min(paint * diffuse * rim + shine, 1.0);
  finalColor = vec4(c, 1.0) * cover * uFade;
}`;

let numbers: Texture | null = null;

export class BallMesh {
  readonly mesh: Mesh<MeshGeometry, Shader>;
  /** Tilted so numbers start in view, but not all alike. */
  private turn: Quat;

  constructor(id: number, radius: number) {
    numbers ??= numberTexture();
    const r = radius;
    const geometry = new MeshGeometry({
      positions: new Float32Array([-r, -r, r, -r, r, r, -r, r]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const c = ballColour(id);
    const shader = Shader.from({
      gl: { vertex, fragment },
      resources: {
        ball: {
          uTurn: { value: new Float32Array([0, 0, 0, 1]), type: 'vec4<f32>' },
          uPaint: {
            value: new Float32Array([(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]),
            type: 'vec3<f32>',
          },
          uId: { value: id, type: 'f32' },
          uFade: { value: 1, type: 'f32' },
        },
        uNumbers: numbers.source,
      },
    });
    this.mesh = new Mesh({ geometry, shader });
    // Quarter turn about y brings the number to face the viewer.
    this.turn = [0, -Math.SQRT1_2, 0, Math.SQRT1_2];
    this.spin({ x: 0, y: 0, z: -Math.PI / 2 }, 1); // and this one sets it upright
    this.spin({ x: Math.sin(id * 2.1) * 0.5, y: Math.cos(id * 3.7) * 0.5, z: 0 }, 1);
  }

  /** Turns the ball at angular velocity `w` for `dt` seconds. */
  spin(w: { x: number; y: number; z: number }, dt: number): void {
    const rate = Math.hypot(w.x, w.y, w.z);
    if (rate * dt > 1e-6) {
      const s = Math.sin((rate * dt) / 2) / rate;
      const [ax, ay, az, aw] = [w.x * s, w.y * s, w.z * s, Math.cos((rate * dt) / 2)];
      const [bx, by, bz, bw] = this.turn;
      const q: Quat = [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
      ];
      const len = Math.hypot(...q);
      this.turn = q.map((v) => v / len) as Quat;
    }
    this.uniforms.uTurn.set(this.turn);
  }

  set fade(v: number) {
    this.uniforms.uFade = v;
  }

  private get uniforms(): { uTurn: Float32Array; uFade: number } {
    return this.mesh.shader!.resources.ball.uniforms;
  }
}
