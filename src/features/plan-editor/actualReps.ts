import { S } from '../../i18n/strings'

/** Older apps recorded a single rep when checking off a set to failure without entering reps. */
export function formatActualReps(set: { reps?: number | null; to_failure?: boolean }, toFailure = set.to_failure): string {
  if (toFailure && (set.reps === 0 || set.reps === 1)) return S.editor.failureReps
  return set.reps == null ? '—' : String(set.reps)
}

export function failedAttemptLabel(toFailure?: boolean) {
  return toFailure ? S.states.inlineFail : S.common.failure
}
