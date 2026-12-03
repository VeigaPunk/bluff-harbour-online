# Bluff Harbour — style

**Rejected cliché:** the green-felt casino table with neon chips. This is a working harbour tavern at night, not a casino.

**Medium:** flat vector with thick dark outlines (2–3 px at stage scale), era-of-Flash shading: two-tone fills plus one hard highlight, no gradients except the lantern glow and the window sky. Fixed 960×540 stage, scaled crisply and letterboxed on near-black.

**Palette**
| Role | Colour |
| --- | --- |
| Outline / ink | `#1a1210` |
| Table wood (ground) | `#6b4426` base, `#7d5230` planks, `#4e301a` grain/shadow |
| Window night sky / harbour | `#0f2233` → `#1d3b52`, sea `#17324a`, moon `#f3e6c0` |
| Leather cups | `#7a2e22` body, `#9c4030` highlight, `#4a1a14` rim shadow |
| Dice (hero) | ivory `#f4ecd8`, pip `#1a1210`, edge shade `#cfc3a6` |
| Matching dice on reveal (signal) | brass glow `#ffcf5a` ring |
| Wild ones (signal 2) | sea-glass `#6fd6c4` ring |
| Danger / loss | lantern red `#e0503a` |
| Chalk slate | `#2b2f2e` board, chalk `#e8e6dc` |
| UI panels | dark oak `#2a1a12` with brass border `#c79a4a`, text parchment `#f1e3c4` |

**Luminance order:** table wood < cups < dice and slate < UI highlights. Your own dice are the brightest object on screen.

**Typography:** two roles. Display: one chunky serif-ish face from the system stack (`Georgia, 'Times New Roman', serif`, bold, letter-spaced caps) kept to the one decorative voice — the `BLUFF HARBOUR` wordmark, the screen headings and the title tagline. Interface: JetBrains Mono NL (no ligatures) for everything else — seat names, the HUD, callouts and bubbles, the bid picker and its big quantity, buttons (big ones in spaced upright caps), bot cards, toggles, the lobby (with the room code large and letter-spaced, since people read it out and type it), the result rank and medal, the music dock and panel, and the chalk on the slate — body text at 10–14 px, parchment or dim brass on oak, its fixed advance lining up counts, codes and track times. Bold is upright only: the set has no bold italic. One `@font-face` family, `Harbour Mono`, uses the installed `JetBrainsMonoNL Nerd Font Mono` when present and otherwise the bundled OFL subset in `assets-src/fonts/` (regular, bold, italic woff2); the stack ends in `ui-monospace, monospace`.

**Motion:** cups lift with a short anticipation dip then a fast rise (ease-out), dice tumble on roll (3–4 frames of random faces then settle), a lost die arcs off the seat toward the window and splashes. Turn indicator: brass lantern glow pulsing under the active seat.

**Backdrop:** back wall of dark planks, one wide window showing masts, a moon and slow-moving sea lines; a hanging lantern top-centre that sways a few pixels; a tankard and candle on the table edge as props.
