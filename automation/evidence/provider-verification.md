# Official CLI observations

Observed on 2026-12-02. The local controller database and raw logs reside in `automation/runs/`.

| Provider | Evidence | Outcome |
| --- | --- | --- |
| Codex CLI 0.173.0 | ChatGPT sign-in and CLI catalog included `gpt-6.2-sol`. | A bounded worker started an actual session. Its first attempt hit workspace policy and produced no file. After scoped permission approval, the Windows MXC compatibility check passed and the saved worker session read both contracts. Its write failed because the scoped file's parent directory did not exist. |
| Antigravity CLI 1.5.22 | `agy models` listed `gemini-4-hydrogen-medium`, and `agy usage` returned account quotas. | A bounded Hydrogen worker read both contracts. Headless Git status permission was denied and no file was produced. |
| Claude Code 2.1.334 | Claude Pro's signed-in model picker selected Sonnet 5.5. A tools-disabled CLI turn reported exact model `claude-sonnet-5-5` in its init event and returned the requested `SONNET_PROBE_OK`. | Subscription model access verified. |

The bounded smoke task used three attempts. No smoke artifact was integrated. The controller now prepares permitted output parent directories before launching a worker. The earlier logs and attempt count remain available for inspection.
