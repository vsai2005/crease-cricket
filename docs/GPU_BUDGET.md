# Included compute budget

Additional spending: **0**. Colab allocation declared by user: **200 CU/month**. Account balance is unknown until official `colab usage` succeeds. No GPU sessions have been launched by this project.

| Workload | Planning ceiling CU | Measured use CU |
|---|---:|---:|
| Stadium | 50 | 0 |
| Human characters | 50 | 0 |
| Textures/materials | 30 | 0 |
| Animation | 30 | 0 |
| Rendering/validation | 20 | 0 |
| Reserve | 20 | 0 |

These are ceilings, not targets. Ordinary modeling and small exports run locally on CPU. A single persistent scheduling queue must serialize remote GPU workloads. Unknown balance prevents dispatch. Record estimated CU separately from measured account deltas. Never buy units or invoke `colab pay`. Accelerator selection depends on measured requirements; A100 is not the default. Always retain checkpoints and stop the runtime after output validation. No task presently justifies a cloud accelerator.
