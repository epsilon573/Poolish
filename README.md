# Poolish
Multiplayer pool game with a realistic physics engine.

So far there is a one-player practice table. The rules of 8-ball and online play come next.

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
- `apps/web`: the browser game. `game.ts` holds the state, `view.ts` draws it with PixiJS, `App.tsx` has the React controls.

## How the physics works
`simulateShot(table, balls, shot)` finds the exact time of the next contact, jumps to it, resolves it and repeats until everything stops. Fast balls therefore cannot pass through each other. It returns plain data: the events in order (for rules and sound) and keyframes for each ball, which `sampleTrack` turns into a position at any time.

Balls skid, roll and spin on the cloth, and friction acts at ball and cushion contacts. When touching balls are hit, as in a break, they are treated as stiff springs so that the impact is shared. Cushion contact is simplified: it acts level with the ball's centre.

Constants are in `packages/physics/src/constants.ts`, and table and pocket sizes in `table.ts`.
