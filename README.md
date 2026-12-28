# Poolish
Multiplayer pool game with a realistic physics engine.

Play 8-ball online by sending a friend a link, on one screen, or practise alone.

## Run it
Needs Node 22.12 or newer (`nvm install` picks up `.nvmrc`).

```bash
npm install
npm run dev        # web on http://localhost:5173, game server on 2567
npm run dev:lan    # the same, but reachable from other devices on your network
npm test
npm run typecheck
```

## Layout
- `packages/physics`: the table, balls and shot simulation. No dependencies and no DOM, so the game server can run the same code.
- `packages/rules`: judges a finished shot from its events and returns the next match state. Also free of DOM code.
- `packages/protocol`: the messages between browser and server, and the checks on them.
- `apps/server`: the Colyseus game server. `match.ts` is the authoritative match, `room.ts` connects it to players and timers.
- `apps/web`: the browser game. `game.ts` holds the state, `view.ts` draws it with PixiJS, and the `.tsx` files are the React interface. `online.ts` is a match played through the server.

## How online play works
Browsers send only how a player lines up and shoots. The server checks the turn and the input, simulates the shot, applies the rules and sends both players the ball paths to replay.

- A turn lasts 30 seconds from when the balls stop. Running out is a foul; three in a row loses.
- A player who refreshes or drops out has 60 seconds to return to their seat. Leaving on purpose loses at once.
- Matches live in the server's memory, so restarting it ends them. `GAME_PORT` changes its port.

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
