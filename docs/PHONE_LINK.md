# The phone as a bat

Two ways to use it, both from the set-up screen:

- **Phone as a bat** (no camera): the phone's swing plays the same stroke as the buttons. Direction: where the bat is
  swung. Timing: the swing. Power: its speed. In the air: the thumb held on the phone. A tap asks for the next ball.
- **Camera** with "Use phone as bat (beta)": the camera sees the hands, the phone gives the bat's direction and the swing.

## How they connect

| Where | How | Code |
|---|---|---|
| The website | Straight from phone to game (WebRTC data channels). The two find each other once through `/api/link`. | 8 letters and digits |
| `npm run dev`, `npm run mobile` | The relay in `packages/phone-link/relay.ts`. Add `?link=direct` to try the website's way. | 4 digits |

`/api/link` is a managed Azure Function (`api/`), which the Free plan of Static Web Apps includes. It keeps two short texts in
memory for each code, for three minutes at most. `tools/link_service.mjs` runs the same code on the local servers.

There is no STUN or TURN server, so no other company sees an address. The price: both devices must be on the same Wi-Fi, and
guest networks that separate devices will not work. The game says so when a phone answers and cannot be reached.

## Parts

- `apps/phone/main.ts`, `phone.html`: the phone's page. `packages/phone-link/rtc.ts`: both ends of the direct link.
- `packages/phone-link/stroke.ts`: a stroke from the bat's direction 60 times a second. It is decided 60 ms into the swing and
  meets the ball at 110 ms; lifting the bat back is not a stroke. `apps/web/src/input/phoneStroke.ts` turns it into a shot.
- `apps/web/src/phoneBat.ts`: the game's end. `apps/web/src/PhonePair.tsx`: the QR code and the steps.

## Checked, and not checked

`tests/e2e/phoneLink.spec.ts` joins, calibrates, bats and joins again with a second page as the phone. Its sensors are simulated.
Nobody has played it with a real phone in the hand yet: the swing speeds and the 110 ms are estimates until then.
