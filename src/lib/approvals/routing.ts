/** APR-3 and APR-5 routing. The database mirrors resolveApprover in leave_route(). */

export interface Delegation {
  approverId: string;
  delegateId: string;
  startDate: string;
  endDate: string;
}

export interface Approver {
  approverId: string | null;
  via: "manager" | "delegate" | "hr";
}

/**
 * Manager, or the manager's delegate active on `date`, or the first HR user when there is no
 * manager. A manager or delegate who has left (`isActive` false) is skipped, falling back to HR.
 */
export function resolveApprover(
  employee: { id: string; managerId: string | null },
  date: string,
  delegations: readonly Delegation[],
  hrIds: readonly string[],
  isActive: (employeeId: string) => boolean = () => true,
): Approver {
  const hr = (): Approver => ({
    approverId: [...hrIds].sort().find((h) => h !== employee.id) ?? null,
    via: "hr",
  });
  const manager =
    employee.managerId && employee.managerId !== employee.id
      ? employee.managerId
      : null;
  if (!manager) return hr();
  const delegate = delegations
    .filter(
      (d) =>
        d.approverId === manager &&
        d.startDate <= date &&
        date <= d.endDate &&
        d.delegateId !== employee.id &&
        isActive(d.delegateId),
    )
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  if (delegate) return { approverId: delegate.delegateId, via: "delegate" };
  return isActive(manager) ? { approverId: manager, via: "manager" } : hr();
}

/**
 * Who a request escalates to from `currentApproverId`: that approver's manager, else HR. Never the
 * requester (skip a level instead) and never the current approver again.
 */
export function escalationTarget(
  currentApproverId: string,
  requesterId: string,
  managerOf: ReadonlyMap<string, string | null>,
  hrIds: readonly string[],
): string | null {
  const seen = new Set<string>([currentApproverId]);
  let candidate = managerOf.get(currentApproverId) ?? null;
  while (candidate && (candidate === requesterId || seen.has(candidate))) {
    seen.add(candidate);
    candidate = managerOf.get(candidate) ?? null;
  }
  if (candidate) return candidate;
  return (
    [...hrIds]
      .sort()
      .find((h) => h !== requesterId && h !== currentApproverId) ?? null
  );
}
