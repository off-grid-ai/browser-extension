import { DesktopRequestError } from './link'
import { desktopErrorCopy, Unauthorized } from './desktop-errors'

/** Address cleanup depends on a confirmed rejection, not an uncertain network failure. */
export function runFailure(
  error: unknown,
  context: { phase: 'start' | 'resume'; accepted?: boolean }
): { clear: boolean; silent: boolean; message: string } {
  const stale =
    context.phase === 'resume' &&
    error instanceof DesktopRequestError &&
    error.code === 'run_not_found'
  const rejected =
    context.phase === 'start' &&
    !context.accepted &&
    (error instanceof DesktopRequestError || error instanceof Unauthorized)
  return { clear: stale || rejected, silent: stale, message: desktopErrorCopy(error) }
}
