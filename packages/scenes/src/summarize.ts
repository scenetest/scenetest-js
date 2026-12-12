import type { RunSummary, SceneReport } from './types.js'

/** Count a run's scenes, assertions, warnings and console errors. */
export function summarize(scenes: readonly SceneReport[]): RunSummary {
  let total = 0
  let passed = 0
  let warnings = 0
  let consoleErrors = 0
  let completed = 0
  for (const scene of scenes) {
    total += scene.assertions.length
    passed += scene.assertions.filter((a) => a.result).length
    warnings += scene.warnings.length
    consoleErrors += scene.consoleErrors.length
    if (scene.status === 'completed') completed++
  }
  return {
    scenes: scenes.length,
    completed,
    failed: scenes.length - completed,
    assertions: { total, passed, failed: total - passed },
    warnings,
    consoleErrors,
  }
}
