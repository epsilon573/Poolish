# Poolish
Multiplayer pool game with a realistic physics engine.

So far: 8-ball for two players on one screen, and a practice table. Online play comes next.

## Run it
Needs Node 22.12 or newer (`nvm install` picks up `.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run typecheck
```

## Layout
- `packages/physics`: the table, balls and shot simulation. No dependencies and no DOM, so the game server can run the same code.
- `packages/rules`: judges a finished shot from its events and returns the next match state. Also free of DOM code.
- `apps/web`: the browser game. `game.ts` holds the state, `view.ts` draws it with PixiJS, `App.tsx` has the React controls.

## The rules
Simplified 8-ball, without calling pockets:
- **Break:** from behind the line. Pot a ball or drive four to a cushion. An 8 potted on the break goes back on the table.
- **Groups:** after the break, the first ball potted on a legal shot decides solids or stripes.
- **Fouls:** potting the cue ball, hitting nothing, hitting the wrong ball first, or no pot and no ball reaching a cushion after contact. The other player may then place the cue ball anywhere.
- **The 8:** pot it legally after clearing your group to win. Pot it early or on a foul and you lose.

## How the physics works
`simulateShot(table, balls, shot)` finds the exact time of the next contact, jumps to it, resolves it and repeats until everything stops. Fast balls therefore cannot pass through each other. It returns plain data: the events in order (for rules and sound) and keyframes for each ball, which `sampleTrack` turns into a position at any time.

Balls skid, roll and spin on the cloth, and friction acts at ball and cushion contacts. When touching balls are hit, as in a break, they are treated as stiff springs so that the impact is shared. Cushion contact is simplified: it acts level with the ball's centre.

Constants are in `packages/physics/src/constants.ts`, and table and pocket sizes in `table.ts`.
