# DINNER AT FOUR — Turkey Escape (v5)

A turkey escapes becoming Thanksgiving dinner. Farmer Bram and his dog
Biscuit chase it through 5 zones (Farmyard → Barn → Pantry → Kitchen →
Freedom Woods) before dinner at 4:00 PM. The second verb is LURE: throw a
corn decoy, and if the farmer chases it into his own oven blast he staggers
(+600, "OVEN TRAP!").

## The lever (v5 vs v3/v4)

v3/v4 lost on ART STYLE ("generic low-poly look", "flat colors", "a fan of
flat feathers rather than a character"). v5 rebuilds the characters from the
first build, per the character-model playbook §2:

- **OUTLINE** — inverted hull, pixel-width, smoothed normals + flat/unlit
  colour on every character part. Dark warm brown, never pure black.
- **SILHOUETTE-FIRST** — rounded shapes (circles = friendly), big head,
  one spike (the tail fan, foreshortened, centre feather longest).
- **FACE + EXPRESSION** — eyes with pupils + highlight, eyebrows (farmer
  angry, turkey alarmed), beak, wattle, blush, mustache, open mouth.
- **GROUNDING + SCALE** — contact shadows under every actor; one proportion
  table (turkey 0.9 m, farmer 1.8 m); the cover freeze is a STAGED close
  encounter so both read at comparable screen size (the turkey must NOT read
  bigger than the farmer).

## Play

- ← → move lanes · SPACE jump / hold to glide · ↓ slide · L throw a corn decoy
- ENTER start · R restart after caught/escaped
- Autopilot (`?mode=record`) flies the full run deterministically for the record.

## Shots

- `node capture.mjs` — record + 4 screenshots + contact sheet + checks.json
- `node capture.mjs --cover-only` — cover shot only (camera probe)

## Files

- `main.ts` — hand-in program (copies game/ + screenshots/, writes dossier.json)
- `game/index.html` + `game/src/{main,world,util}.js` — the game (Three.js, vendored)
- `game/vendor/three.module.min.js` — vendored library (minified, never counted as source)
- `vendor/makefun-game.ts` — kit copy, unchanged
