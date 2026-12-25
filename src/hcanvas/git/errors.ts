export type HcGitErrorCode =
  | 'git_missing'
  | 'not_a_repo'
  | 'validation_error'
  | 'identity_missing'
  | 'no_staged_changes'
  | 'branch_exists'
  | 'branch_invalid'
  | 'branch_unmerged'
  | 'no_upstream'
  | 'no_remote'
  | 'non_fast_forward'
  | 'operation_in_progress'
  | 'unsupported_repo_layout'
  | 'no_operation'
  | 'conflict'
  | 'git_failed';

/** A user-actionable Git error; routes serialize status/code/hint as JSON. */
export class HcGitError extends Error {
  constructor(message: string, public readonly status = 400, public readonly code: HcGitErrorCode = 'git_failed', public readonly hint?: string) {
    super(message);
    this.name = 'HcGitError';
  }
}
