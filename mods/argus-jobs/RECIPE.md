# Argus jobs

Runs a job as a graph of agent steps from a template in `argus.json`, passes each step's result file to the steps after it, and stops at the steps marked `wait`.

## What you see

The panel view is a placeholder for now.

## How it behaves

- Engine: the copy with `props().view === "engine"` renders `div().size(0)` and, outside `checking()`, runs a 1 s timer. A tick runs only when this copy holds `argus-jobs.engineLock` (`lib/sync.js`, 120 s) and no tick runs (`createGate`).

## Built from

- `job.js` (model and state machine), `launch.js` (hc and git arguments), `runner.js` (I/O through injected Herdr calls). All tested with `node --test`.

## Watch out

- A step is saved as `starting` before its agent starts. A tick that finds a `starting` step adopts the terminal with its `argus.job` and `argus.step` labels, so a restart never starts a step twice.
