import { kvs } from '@forge/kvs';
import { ChecklistItem, GuardAnalysisReport } from '../types/index.js';

const REPORT_PREFIX = 'contextguard:report:';

function reportKey(issueKey: string): string {
  return `${REPORT_PREFIX}${issueKey}`;
}

export async function getStoredReport(issueKey: string): Promise<GuardAnalysisReport | null> {
  try {
    const data = await kvs.get<GuardAnalysisReport>(reportKey(issueKey));
    return data ?? null;
  } catch {
    return null;
  }
}

export async function saveReport(report: GuardAnalysisReport): Promise<void> {
  await kvs.set(reportKey(report.issueKey), report);
}

/**
 * Merges prior checklist completion state into newly generated checklist items.
 */
export function mergeChecklistState(
  freshChecklist: ChecklistItem[],
  previousChecklist: ChecklistItem[] | undefined
): ChecklistItem[] {
  if (!previousChecklist || previousChecklist.length === 0) {
    return freshChecklist;
  }

  const completedTitles = new Set(
    previousChecklist.filter((item) => item.completed).map((item) => item.title)
  );

  return freshChecklist.map((item) => ({
    ...item,
    completed: completedTitles.has(item.title) ? true : item.completed
  }));
}

export async function toggleChecklistItem(
  issueKey: string,
  itemId: string,
  completed: boolean
): Promise<GuardAnalysisReport> {
  const existing = await getStoredReport(issueKey);
  if (!existing) {
    throw new Error(`No saved ContextGuard report found for ${issueKey}`);
  }

  const updatedChecklist = existing.checklist.map((item) =>
    item.id === itemId ? { ...item, completed } : item
  );

  const updatedReport: GuardAnalysisReport = {
    ...existing,
    checklist: updatedChecklist
  };

  await saveReport(updatedReport);
  return updatedReport;
}
