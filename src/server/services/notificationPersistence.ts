export type NotificationCandidate = {
  eventKey: string;
  rfqId: string;
  title: string;
  message: string;
  severity: "warning" | "danger" | "info";
  createdAt: string;
  priority: boolean;
  action?: "REVISION" | "DETAIL" | "APPROVAL";
};

export function missingNotificationCandidates(
  candidates: NotificationCandidate[],
  existingEventKeys: Iterable<string>,
): NotificationCandidate[] {
  const known = new Set(existingEventKeys);
  return candidates.filter((candidate) => {
    if (known.has(candidate.eventKey)) return false;
    known.add(candidate.eventKey);
    return true;
  });
}
