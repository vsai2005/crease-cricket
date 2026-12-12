# Manual batting controls (QUEUED, received 2026-12-12)

Sai: "This replaces the earlier bat controller cancel: please do build it now, in this form." **Start after the
physics plan and the realistic players plan (docs/PLAYERS_PLAN_QUEUED.md); do not interrupt them.** Full plan: Doc
"Bat controller: research and plan" (https://claude.ai/artifact/HwtGS6t77ZXxbkW21WFLzT), section "Main scheme: Real
Cricket-style on-screen controls" - read it before starting. Add tests and commit when it works.

Manual batting controls like the Real Cricket 25 mobile game:
- Direction joystick, bottom left: drag toward where to hit, centre = straight; a swipe on the left half also sets it.
  Desktop: mouse drag or arrow keys.
- Shot buttons, bottom right: Front Foot (W), Back Foot (S), Advance down the pitch (A), Leave (L, hidden in T20/ODI).
- Loft toggle above them (Shift): on = aerial, off = ground. Resets each ball.
- Run and Stop buttons appear after the shot (R / Space).
- Timing meter: bar with a green middle zone and a sweeping cursor; the shot press is judged on it (green clean,
  yellow edge or mistimed, red miss). Slower sweep for spin.
- Confidence meter per batter: starts low, fills with good shots; below ~50 % lofted shots carry less and find
  fielders more.
- Feedback: Early / Good / Perfect / Late label, vibration on phones.
- On phones these are touch buttons: thumb-sized (56 px+), semi-transparent, movable and resizable in settings.

One input layer turns touch, mouse, keyboard and gamepad into these actions, feeding the batting logic and both
meters.
