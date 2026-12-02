# Engineering contract

Build the camera-controlled cricket vertical slice described in blueprint.txt. Do actual implementation and preserve evidence. No fabricated completion, performance or camera accuracy claims.

Ownership: root owns apps/web, package.json and integration. Gameplay agent owns packages/cricket and tests/cricket.test.ts. Motion agent owns packages/motion and tests/motion.test.ts. Automation agent owns automation, docs/automation.md and tests/supervisor.test.mjs. Do not edit another agent's files without coordination.

Use TypeScript, Three.js, Vite and Vitest. Keep motion independent of cricket scoring. No external paid services, publishing or destructive commands. Use original procedural geometry until an exact external asset license has been reviewed. No real player likenesses. Camera footage stays on device. Stop all camera tracks on exit. Human live-camera validation is an acceptance gate, never simulated as completed.

Read docs/contracts.md before coding. Run focused tests. Report limitations. Supervisor runs bounded tasks, records output and stops on failed verification; humans can pause it. Do not recursively spawn agents from automated tasks.
