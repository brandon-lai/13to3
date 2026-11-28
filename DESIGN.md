---
name: Thirteen to Three
description: >-
  A browser flight sim of a rocket booster's return to the tower. The flight is the artifact;
  the interface is the launch webcast's broadcast graphics laid over it, and the guidance
  computer's readouts the player flies by.
colors:
  primary: "#f9a648"
  primary-hover: "#ffbb74"
  on-primary: "#070e18"
  background: "#070e18"
  surface: "#0e1622"
  surface-raised: "#151e2c"
  well: "#202938"
  border: "#364050"
  input-edge: "#78818f"
  text: "#e6eaf0"
  text-strong: "#f3f5f9"
  text-muted: "#9ba4b0"
  go: "#54d795"
  on-go: "#070e18"
  no-go: "#fc7a75"
  on-no-go: "#070e18"
  go-tint: "#0f3924"
  no-go-tint: "#4f1a19"
  dawn-tint: "#4c2e0a"
  on-dawn-tint: "#ffdebe"
typography:
  display:
    fontFamily: Archivo
    fontSize: 88px
    fontWeight: 800
    lineHeight: 0.96
    letterSpacing: -0.03em
    fontVariation: "'wdth' 112"
  headline:
    fontFamily: Archivo
    fontSize: 36px
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: -0.02em
    fontVariation: "'wdth' 108"
  title:
    fontFamily: Archivo
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: Archivo
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: Archivo
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.35
  readout:
    fontFamily: Archivo
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1
    fontVariation: "'wdth' 78"
  readout-unit:
    fontFamily: Archivo
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1
    fontVariation: "'wdth' 88"
rounded:
  control: 6px
  panel: 10px
  sheet: 16px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 40px
  3xl: 64px
  4xl: 96px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    typography: "{typography.label}"
    height: 44px
    padding: 0 18px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    typography: "{typography.label}"
    height: 44px
    padding: 0 16px
  telemetry-strip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-strong}"
    typography: "{typography.readout}"
    height: 76px
  call-go:
    backgroundColor: "{colors.go}"
    textColor: "{colors.on-go}"
    rounded: "{rounded.control}"
  call-no-go:
    backgroundColor: "{colors.no-go}"
    textColor: "{colors.on-no-go}"
    rounded: "{rounded.control}"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: 16px
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: 44px
  input-edge:
    backgroundColor: "{colors.input-edge}"
    width: 1px
  divider:
    backgroundColor: "{colors.border}"
    height: 1px
  caption:
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
  notice:
    backgroundColor: "{colors.dawn-tint}"
    textColor: "{colors.on-dawn-tint}"
    rounded: "{rounded.panel}"
    padding: 12px 16px
  page:
    backgroundColor: "{colors.background}"
    textColor: "{colors.text}"
---

# Thirteen to Three

## The scene

Someone who has just watched a booster catch on a launch webcast, at a desk or on the couch,
in the evening, lights low. They want to sit in the flight director's chair for the last
sixty seconds. Dark interface, because it sits over a sky and the room is dim; dense where
the guidance computer speaks, quiet everywhere else.

## The world: the launch webcast at first light

The mechanism is one sentence: you fly a real booster's return with the flight computer's
tools, and the run plays back as a webcast. The page this category always ships is a black
starfield with a neon HUD. This one doesn't.

The audience's world, by material: the webcast's broadcast graphics (the telemetry strip,
the engine diagram, the T-plus clock), the long-lens photographers on the beach at dawn with
their heat shimmer, the flight director's GO / NO-GO poll on the call loop, stainless steel
that comes home sooty, the causeway countdown clock, and range-safety charts with hazard
boxes over the Gulf. The PRD pins the first: every replay looks like a webcast with the
telemetry strip at the bottom. So the interface is broadcast graphics, rendered in our own
vocabulary (no network's actual design, no logos), and the colour comes from the second:
the blue hour before sunrise over the Gulf, and the first light on the horizon.

- **Colour posture: restrained, with a committed scene.** The 3D sky carries the colour;
  the chrome is blue-hour neutrals with one dawn accent under 5% of the viewport. The
  accent marks lit engines, the one filled action per view, links, and levels read as a
  fill (the throttle lever, the score meters). Green and red belong to the guidance
  computer: the predicted path inside or outside the catch box, its verdict in words, and
  the tower GO / NO-GO call. Red also marks an error, which is a refusal; confirmations are
  plain text with a check, never green. Neither colour decorates.
- **Type: one family, two widths.** Archivo's width axis does what a broadcast package does:
  condensed numerals for readouts that update twenty times a second (tabular figures, so
  digits never jitter), and a slightly expanded heavy cut for display. It is a grotesque
  with real width range, which is the reason for it over a generic UI face.
- **Surfaces: solid broadcast panels.** Readouts sit on opaque blue-hour panels with a hairline
  ring, never on glass or blur: legibility over a moving sky is the job. Radii are small
  (6 / 10 / 16 px), because broadcast graphics are cut, not pillowed.
- **Motion: the flight moves, the interface doesn't.** Readouts never animate their numbers.
  The one authored moment is the engine diagram's switch from thirteen lit to three.

## The signature

The engine diagram. Thirty-three nozzles in three rings; during the landing burn the inner
thirteen glow, and at the switch ten go dark and three stay lit. It is the game's core skill,
its name, its wordmark, and its favicon. On the landing page it is the logo; in flight it sits
in the telemetry strip and tells you, in one glance, which engines you have left. Through
the landing burn and the final descent a larger copy sits above the captions, so the switch
happens where the player is already looking.

## Colour

Ramps were built in OKLCH with culori (`scripts/design/palette.mjs`), one hue held per ramp:
`dusk` (258) for neutrals, `dawn` (66) for the accent, `sea` (158) and `flare` (24) for
status. Semantic tokens point at ramp steps; components use only semantic tokens.

Measured pairs (WCAG 2.x): body text 15.0:1 on panels, muted text 6.6:1 on the raised hover
(the lowest text pair), accent text 10.9:1, ink on the accent fill 9.7:1, GO text 10.0:1,
NO-GO text 7.1:1, input edges 4.6:1 against panels. Inputs use `input-edge` rather than
the divider colour, which measured 2.8:1 and failed the 3:1 boundary rule.

## Type

Archivo, self-hosted through next/font, variable in weight and width. Weights 400 / 500 /
600 / 700 / 800, with 700 for titles. Body is 1.0625rem at 1.6 (17 px at the default
size); secondary text is 0.9375rem and units 0.8125rem. Every step is in rem, so the whole
scale follows the reader's font size and keeps its order. Display is fluid, `clamp(3rem, 8vw, 5.5rem)`; the front
matter records its maximum. Readouts use `font-variant-numeric: tabular-nums` and width 78.
Labels are sentence case, never tracked capitals; the one exception is the call itself,
"TOWER GO" and "NO-GO", which is how the call is spoken on the loop and appears only on
those two buttons.

## Layout

Experience surfaces (the flight, the replay) are full-bleed: the scene fills the viewport and
the chrome sits at the edges: the top bar, the telemetry strip along the bottom, the guidance
readouts on the right, the call prompts at the lower right above the strip (beside the
readouts' column, never under it, so a short laptop window can't hide the call), and the
narration captions opposite them at the lower left. The HUD is three rows (top bar, scene, strip), so on
a short phone the overlays shrink before anything covers the bar or the strip. The landing page persuades with one idea
per screen over the live scene.

The landing scene is one wide two-shot from a boat offshore, with the sun behind the camera:
the booster on thirteen engines above the tower, tightening onto the arms as it comes down.
The camera's optical centre sits at 70% of the width, so the booster frames beside the title
card rather than behind it. Its first frame is `public/poster.jpg`, which paints before the 3D
view is ready and stays put under reduced motion until someone presses play. A dark fade
behind the overlaid header keeps the navigation legible over a bright sky. The hero is at
least a screen tall and grows when the card needs more, so a short phone or high zoom never
clips the headline; on phones the card fills most of that first screen and the scene is
its backdrop. The model page is for reading: 68ch measure, tables that pin
the parameter name. Phones keep the strip and the call buttons, and drop the secondary
readouts into a disclosure whose toggle is labelled with the path's verdict ("In the box",
"109 m off"), so the catch-box call never rests on colour alone. While a call is open it is
the only prompt; the next cue waits for it.

## Known lint waivers

- sloplint gate 20 (no hallmark stamp) is hallmark bookkeeping and does not apply.
- sloplint gate 62 can fire on Base UI's `[data-starting-style]` selectors, which only exist
  while animating.
- transitions-agent 0.11.2 reports the dialogs, menus, select and tooltip as untransitioned.
  It doesn't read Tailwind's `data-starting-style:` and `data-ending-style:` variants. They
  do animate, opacity plus a 0.95 scale under `motion-safe`, on the `--ease-out` curve:
  dialogs 300 ms in and 150 ms out, menus and select 200 / 150, tooltips 150 / 100.
