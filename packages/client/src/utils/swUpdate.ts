export function shouldShowServiceWorkerUpdate(
  pending: boolean,
  isNative: boolean,
  phase: string | undefined,
): boolean {
  return pending && !isNative && phase !== 'playing';
}
