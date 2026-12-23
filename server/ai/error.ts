export type AiErrorKind =
  | 'timeout'
  /** Couldn't be reached or started at all. */
  | 'spawn'
  /** Not signed in, or the key was refused. */
  | 'auth'
  /** The AI_ settings are incomplete or wrong. */
  | 'setup'
  /** The service refused the request (unknown model, out of credit…). */
  | 'service'
  /** Ran, but gave back nothing usable. */
  | 'output'
  /** Claude Code reported an error. */
  | 'claude'
  /** The answer was rejected by the validator twice. */
  | 'invalid';

/** Any failure to get an answer from the AI, whichever one is set up. */
export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}
