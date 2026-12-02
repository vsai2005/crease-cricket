# Development queue

The live queue is SQLite, exposed by `python -m automation status` and the localhost dashboard. This file describes acceptance, not a second mutable status database.

| Task | Depends on | Required evidence |
|---|---|---|
| Foundation/contracts | — | repository, shared instructions, typed APIs |
| Controller/CLI routing | contracts | unit tests, actual official CLI probes, bounded smoke execution |
| Legal asset kit | contracts | exact source/license, original bytes, hashes, Blender export and GLB validation |
| Manual over | contracts | seeded six-ball tests, one mutation/ball, reset and pause, browser over |
| Pose prototype | contracts | local model/WASM, permission failure, synthetic camera worker trace |
| Motion integration | manual over, pose | calibration, ordered typed swing, recovery tests |
| Human motion acceptance | motion integration | real camera over; handedness/compact/tracking recovery |
| Premium polish | human motion acceptance | animation/contact review, 30-minute test and consumer-device profiles |
| Expansion | premium | separate scope and evidence; deferred |

Provisional features: rigid-node athlete, illustrative procedural shot poses, procedural spectators, simplified fielding/run outcomes. No claim of a biomechanically verified rig or final production art.
