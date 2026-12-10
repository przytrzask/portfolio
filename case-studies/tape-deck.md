# A VHS effects rack for holiday films that an agent can drive as well as I can

**Code:** [github.com/przytrzask/tape-deck](https://github.com/przytrzask/tape-deck) · **Skills proven:** TypeScript, Effect, WebGL2, Model Context Protocol (MCP), AI agents, ffmpeg, E2E testing, CI/CD

## The story

### Context

I wanted commemorative holiday films with a lo-fi VHS look without After Effects. Tape Deck is a live effects rack: pick tape effects, stack them, move sliders and see the result on your own footage, then cut the film on a timeline. The same film can be built by an agent from one request. Success was the LAAX film, made both ways: by me in the browser, and by an agent over MCP.

### My role and constraints

I built it alone, starting from the rat-stack template and cutting it down to what the app needed. Constraints:

- One host I control (a Mac mini reached over Tailscale). No logins and no internet exposure.
- The footage and asset folders are read-only inputs; projects, versions and exports live in a separate data folder.
- Chromium-based browsers only; no multi-track editing.

### Key decisions

1. **Every action is one contract, projected to the browser and to MCP.** Trimming a clip, changing a look or exporting is the same Effect contract whether the editor or an agent calls it, so both edit the same saved project and an agent can do anything I can.
2. **One time-driven WebGL2 engine for preview, stills and export.** The look is a function of time, so the live preview, the stills an agent checks with `getStill`, and the exported MP4 match frame for frame. Pixel goldens guard the engine.
3. **Versions for people and agents alike.** Projects keep a version history, and an agent's edits are saved as a version when its MCP session ends, so either of us can go back.
4. **Export on the host.** A frame-exact H.264 + AAC MP4 is rendered by ffmpeg on the host as a job, with progress in the editor.

### What went wrong

After a paused seek into a clip that had not played yet, the stage went black. Each panel held its own event connection and the preview kept loading clip videos. I moved every panel onto one shared `/events` connection, capped the preview at 3 clip videos, and made a paused stage keep its last picture until the new clip's video has seeked.

### Result

A demo film was built entirely over MCP: 10 trimmed clips in 4\:3 with the CAMCORDER '94 look, tape transitions, two titles and a music track. The editor has 11 tape effects and 7 looks, titles in five tape-style reveals, overlays with green-screen keying, and one music track.

## The evidence

- README with a screenshot of the editor and frames from the agent-made film: [tape-deck](https://github.com/przytrzask/tape-deck)
- Tests and CI: 89 test files, including pixel goldens for the engine and end-to-end tests of export and versions; CI installs ffmpeg and runs them on every push.
