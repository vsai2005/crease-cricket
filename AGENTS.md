# Engineering contract

Build the camera-controlled cricket vertical slice described in blueprint.txt. Do actual implementation and preserve evidence. No fabricated completion, performance or camera accuracy claims.

Ownership: root owns apps/web, package.json and integration. Gameplay work owns packages/cricket, packages/animation and tests/cricket.test.ts. Motion work owns packages/motion-sdk, packages/pose-engine, packages/motion-core, packages/cricket-motion, packages/motion, apps/motion-lab and tests/motion.test.ts. Automation work owns automation, launchers and tests/test_automation.py. Asset work owns its named tools/ scripts and assets manifests. Task-specific ownership overrides this default. Do not edit another agent's files without coordination.

Use TypeScript, Three.js, Vite and Vitest. Keep motion independent of cricket scoring. No external paid services, publishing or destructive commands. Use original procedural geometry until an exact external asset license has been reviewed. No real player likenesses. Camera footage stays on device. Stop all camera tracks on exit. Human live-camera validation is an acceptance gate, never simulated as completed.

Read docs/contracts.md before coding. Run focused tests. Report limitations. Supervisor runs bounded tasks, records output and stops on failed verification; humans can pause it. Do not recursively spawn agents from automated tasks.

Use the Python SQLite controller rather than the earlier illustrative Node contract. Generate new task prompts with automation.config.generate_prompt. Astro, Astra, Fable and Carbon, including verified aliases, are prohibited. Never use them as a fallback. Provider quota is shared across its models where applicable. Unknown quota is unknown. No paid API fallback or extra Colab units. Do not enable OS startup without approval. Keep exact runtime dependencies in package-lock.json. Run npm run lint, npm test and npm run build for integration. Keep rendering browser tests serialized on this 8GB laptop.
