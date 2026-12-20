export interface NativeBackDecision {
  consumed: boolean;
  showHint: boolean;
  shouldExit: boolean;
  nextDeadline: number;
}

export function resolveNativeBack(now: number, deadline: number): NativeBackDecision {
  if (deadline > now) {
    return { consumed: false, showHint: false, shouldExit: true, nextDeadline: 0 };
  }
  return { consumed: true, showHint: true, shouldExit: false, nextDeadline: now + 2000 };
}
