# Use Pi as the Seed Codebase

Fusion Agent Harness will start from a fork of Pi and treat Pi as seed infrastructure rather than a dependency or an upstream-tracked fork. This gives the project Pi's minimal configurable agent harness as a starting point while allowing Fusion to evolve independently; Fusion-specific behavior should stay in clear modules so inherited Pi code remains replaceable infrastructure rather than the product's core domain.
