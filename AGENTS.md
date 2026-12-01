# Portfolio

A portfolio site and the master record behind the resume, LinkedIn and GitHub. The site is prerendered to static HTML. It sits on the Rat Stack floor: strict types, type-aware lint, a format check, tests, and a commit hook that runs all of them.

## Stack

- `apps/site` (`@portfolio/site`): Foldkit 0.171 on Vite 8, with Tailwind 4. `vite build` prerenders every path in `src/entry.server.ts`'s `prerenderPaths` to `dist/client/*.html`, and `Runtime.hydrate` takes over in the browser.
- `apps/infra` (`@portfolio/infra`): the Alchemy 2 beta Stack `Portfolio` (`alchemy.run.ts`). It deploys `apps/site/src/website.ts` (`Cloudflare.Website.Foldkit` on `workers.dev`) and keeps state in the `alchemy-state-store-portfolio` Worker. Stage `prod` uses the fixed Worker name `portfolio` and serves https://trzasq.me as a Cloudflare custom domain (`prodDomain`: DNS record and certificate managed by Cloudflare; `www.trzasq.me` is an alias serving the same pages, which carry apex canonical links (a 301 needs a zone redirect rule, and the Alchemy OAuth login has no rulesets scope); the zone's Google Workspace MX records are untouched). It still answers on https://portfolio.przytrzask.workers.dev, whose pages carry `https://trzasq.me` canonical links. The canonical origin is `portfolio.json` `links.site`, and `vite.config.ts` prerenders with the same origin. On a pull request it would post the preview URL as a comment. `stacks/github.ts` is the one-time credentials stack (not run yet): it mints the CI token and writes the `CLOUDFLARE_*` GitHub secrets.
- `.github/workflows/ci.yml` runs the checks on every push and PR. Deploy-on-merge (`deploy.yml`) is deferred until the CI secrets exist; see git history for the workflow.
- Turbo hashes the repo-root `public/**`, `case-studies/**`, `brag/**` and `portfolio.json` as inputs of `build` and `test`, so changing them never serves a stale cached build.
- Effect 4.1, TypeScript 7, checked by `effect-tsrs` with the Effect diagnostics in `tsconfig.base.json` set as errors.
- pnpm 11.3.0, Node 24.18.0 (`.nvmrc`), Turbo.

## Content

The repo root holds the job kit's portfolio layout, and the site reads it at build time:

- `portfolio.json`: the master record (the kit schema plus `artifacts[].proof` for the home page's proof cards). `apps/site/src/content/portfolio.ts` decodes it, and the build fails if it doesn't match.
- `case-studies/<slug>.md`: one per artifact, with the kit's sections as headings (Context, My role and constraints, Key decisions, What went wrong, Result, The evidence). Each becomes `/work/<slug>`, and its artifact's `case_study` must point at it.
- `brag/entries/YYYY-MM-DD.md`: curated wins for `/shipped`. Entries without `status: curated` are skipped. An optional `- Date: YYYY-MM-DD` bullet per item gives its own date (it must fall inside the entry's period); without it the item shows the period, like "21–27 Nov 2026". The kit's `resume_rebuild.py` ignores the bullet.
- `public/resume.pdf`: served at `/resume.pdf`.
- Mermaid diagrams stay in the case-study Markdown (` ```mermaid `). At build time `src/build/diagrams-plugin.ts` renders each one to inline SVG with `beautiful-mermaid` (pure TypeScript, no browser; `src/diagrams/render.ts`), so no Mermaid code reaches the browser. Give every diagram an `accTitle:` (its visible caption and SVG `<title>`) and an `accDescr:` (SVG `<desc>`). A diagram that fails to render prints a build warning, and the page shows its source as a code block.

NDA: no client or employer-internal names, people, ticket IDs or internal URLs. Write `[ask: …]` for any fact you don't have; never invent one. Links whose value is still `[ask: …]` aren't rendered.

## Metadata and agent-readable files

- `src/meta.ts` holds each page's title, description, canonical path and the JSON-LD `Person`. `src/document.ts` writes them into the head with the Open Graph tags, the favicon links and the font preload. Values still marked `[ask: …]` never reach metadata: the name falls back to the GitHub handle.
- `src/static-files.ts` builds `robots.txt`, `sitemap.xml` (every prerendered path), `llms.txt`, `shipped.md`, and a copy of each `case-studies/<slug>.md` at `/work/<slug>.md`, byte for byte. `src/build/emit-static-plugin.ts` writes them, plus `404.html`, into `dist/client` from a Vite `buildApp` hook, so the files exist whether `pnpm build` or Alchemy runs Vite.
- Unknown paths answer 404: `renderPage` in `src/entry.server.ts` sets the status from `prerenderPaths`. On Cloudflare, assets serve the prerendered pages, and every miss reaches that handler.
- `public/og.png` (1200×630) is a committed screenshot of `apps/site/og/og-card.html`, which loads the self-hosted font files. Regenerate it after changing the headline or proof cards: `"<Chrome or Chromium>" --headless --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --screenshot=public/og.png "file://$PWD/apps/site/og/og-card.html"`. `public/favicon.svg` is a black-diamond trail marker; `public/favicon.ico` is the same mark as a 32 px PNG in an ICO wrapper.

## Look

- The piste look: tokens in `apps/site/src/styles.css` (`@theme`), every class string in `apps/site/src/styles.ts`, case-study Markdown styled through `src/markdown-views.ts`. Below 760 px (`md`) the page is one column.
- Panels are text-framed ASCII: square `border-2` frames with a dithered shadow (`shadow-dither`, `shadow-dither-sm` on card hover). Inside a panel (`in-panel` variant), `label` becomes an ink tab on the top border, capped `╔═`/`═╗`; outside a panel it stays a plain mono label. Rules are `─` text (`ascii-rule-top`/`-bottom`) and proof numbers get a `▸` (`ascii-arrow`). Every glyph comes from CSS `content` with empty alt text, so it never reaches the DOM or screen readers; `copy.ts` labels keep their `[ … ]`.
- Fonts are self-hosted from `@fontsource-variable/tasa-orbiter` and `@fontsource-variable/geist-mono` (OFL-1.1); `src/document.ts` preloads the Latin TASA Orbiter file. No third-party URL may appear in the build.
- Icons are SVG path data in `src/icons.ts`, copied from simple-icons (CC0-1.0; LinkedIn from 13.0.0, the last release that had it) and lucide-static (ISC, © Lucide Icons and Contributors). Every icon is `aria-hidden` beside visible link text.

## Skier

- On the home page, desktop only (min-width 760 px) and only without `prefers-reduced-motion`, the skier drops in, then rides a carve path down the page as you scroll and leaves tracks. Phones and reduced-motion visitors get the same page with only the static hero picture and never download the rider code.
- One character, never two: the static solid picture shows until the live 3D canvas has drawn its first frame (then `:state(running)` hides it). One 3D skier then rides the whole page. There is no SVG rider. Scroll 0 → `0.45 × vh` (`DROP_SCREENS`) is the drop-in; after `handoffScroll` (a quarter pixel before the drop ends) the same skier, seen from directly above, follows `riderAt` from `path.ts`. The drop-in's last frame equals the run's first frame (`runFrame`): same position, heading, pose, roll and 130 px size, so nothing jumps. Scrolling up reverses it.
- `src/rider/drop-in.ts` is pure and property-tested (`test/drop-in.test.ts`): scroll → progress, box (the measured hero picture → a 130 px box at the rider start), pose (crouch), camera (3/4 front → top-down, `TOP_CAMERA`), yaw and roll. The skier is solid throughout; there is no x-ray layer. On the hero picture the skier also looks away from the pointer: `gazeAt` maps the pointer to −1…1 around the skier's box, `easeGaze` follows it (`GAZE.follow` per frame until `gazeSettled`), and `withGaze` turns the whole skier (`GAZE.yaw`), twists the hip (`twist`, `GAZE.twist`) and leans it (`GAZE.lean`) the opposite way, scaled by `1 − t`, so it fades out over the drop-in and the run's first frame is untouched. The element redraws only while the gaze is still easing, and the gaze rests at 0 until the pointer moves, so the first frame still matches `skier.webp`. In the run, `runFrame` takes the yaw from the path heading, rolls into the turn by `clamp(-heading × 0.5, ±0.35)` (`ROLL`), and crouches deeper the harder it turns (`runPose`, `CARVE_CROUCH`). `src/rider/skier-3d.ts` is the only module that imports `three` (0.186.1, MIT; a `@portfolio/site` dependency): it loads `/models/skier.glb`, builds the rig from `RIG`, and draws into a scissored square on one fixed full-viewport canvas (each frame clears only the previous square, so the rest of the canvas costs nothing), with one flat-shaded vertex-colour material for every part, so its first frame matches `skier.webp`. The element draws only when something changes (scroll, resize, pointer movement over the page, the model loading, the tab becoming visible); a still page runs no frame loop, in the hero or in the run, pauses while `document.hidden`, and disposes WebGL in `disconnectedCallback`. If the GLB or WebGL fails, the picture stays and no run starts.
- `src/rider/path.ts` is pure and property-tested (`test/rider-path.test.ts`, fast-check): `xAt` carves beside each `[data-side]` zone and crosses between zones on a C1 Hermite curve. A crossing borrows up to `CROSS_ROOM` (a quarter) of each neighbouring zone's height, so that with the short `6vh` gaps it still averages about `CROSS_SLOPE` (3) px across per px down and never turns tighter than a few pixels (`crossings`). `riderAt` maps scroll to the rider's page y (36% down the viewport), x and `headingAt`; `riderRange` starts after the drop-in; `keyframes` maps scroll progress to the same y for the tracks, and holds them still until the drop-in ends (`lead`).
- `src/rider/element.ts` binds `<ski-rider>` with Foldkit `CustomElement.define`; SSR emits only the empty `aria-hidden` tag. `src/rider/boot.ts` (in the initial bundle) checks the media queries and lazy-imports `src/rider/ski-rider.ts`, the only module that imports `motion` (14.14.0, MIT). The element draws in its shadow root: the canvas, plus two SVG tracks whose `stroke-dashoffset` it drives with `motion/mini` `animate`, bound to scroll with `scroll()` (native `ScrollTimeline` where supported). The tracks use the same range and y as `riderAt`, so they end under the skier's skis.
- The hero's right side (below the panel on phones, at 60% width) shows a static picture of powder's 3D skier for every visitor, with no JS: `public/skier.webp` (1000×1000, transparent) in a decorative `aria-hidden` `[data-hero-skier]` with `<img alt="">`. It is a capture of the live 3D skier's first frame, so the hand-off to the canvas doesn't jump: `public/models/skier.glb` comes from powder (`art/skier_glasses.py` → `public/models/skier-glasses.glb`; parts `SkiL`, `Boots`, `Shins`, `Thighs`, `Torso`, `ArmL`, `PoleL`, with `SkiL`/`ArmL`/`PoleL` used for both sides). After changing the GLB or the rig, camera, pose or light constants (`src/rider/skier-view.ts`, `src/rider/skier-3d.ts`), run `pnpm dev`, then from a directory with `playwright` installed run `node <repo>/scripts/capture-skier-poster.mjs http://localhost:5173/` (needs `cwebp`), and commit the WebP. Its desktop box in `styles.heroSkier` (`min(46vw,92vh)` square centred at 74vw/50vh) mirrors `HERO_BOX`, and the script crops the same box.
- The hero's "scroll to drop in" hint is in the HTML but shown only while the rider runs (`ski-rider:state(running)`, `md:`, `motion-safe:`).
- The skier's colours are the GLB's vertex colours, from powder's `art/skier_glasses.py` (the owner's gear): charcoal jacket with a black chest band, tan cargo pants, dark brown waffle-knit beanie flecked with blue, white wraparound glasses, sand boots, black pixel-graphic twin tips, orange poles. No palette lives in code.
- Bundle rule: neither `motion` nor `three` may reach the initial `app-*.js`; both live only in the lazy `ski-rider-*.js` chunk. `test/build-output.test.ts` enforces it: no script that `index.html` loads contains `WebGLRenderer` or `ScrollTimeline`, and the rider chunk contains both.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm check` | Lockfile, types, `oxlint`, `oxfmt --check` |
| `pnpm test` | Vitest, including Foldkit scene tests (builds first) |
| `pnpm build` | `vite build` with prerendering |
| `pnpm fix` | `oxlint --fix` and `oxfmt` |
| `pnpm dev` | The Vite dev server for the site |
| `pnpm --filter @portfolio/infra plan --stage <stage>` | Alchemy plan; read-only once the state store exists |

## Rules

- Every commit passes `pnpm check` then `pnpm test` (lefthook). Never pass `--no-verify`: `scripts/vcs-command-policy.js` blocks it for Pi (`.pi/extensions/git-interceptor/`) and Claude Code (`.claude/settings.json`). If the hook fails, fix the failure. Ask the owner before you change `lefthook.yml`.
- No comments in code. Lint directives need a reason.
- Every page's content is in the raw HTML. Browser-only facts load after hydration, never during prerender.
- Views are pure. Imperative DOM work goes in a Foldkit `Mount`, a Subscription or a custom element.
- For now `prod` is deployed by the owner from `main`: `pnpm --filter @portfolio/infra exec alchemy deploy --stage prod`. Agents never deploy or destroy without the owner's go-ahead.
- Test views with Foldkit scene tests (`apps/site/test/*.scene.test.ts`). Prefer property tests for pure logic.
