import type { TaskItem, TeamMember } from '../types/domain';

const FORMULA_TRIGGER_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Neutralizes spreadsheet formula injection (CSV injection) and escapes RFC-4180 quotes.
 */
export function sanitizeCsvCell(rawValue: string | number | null | undefined): string {
  const str = rawValue == null ? '' : String(rawValue);
  const trimmedStart = str.replace(/^\s+/, '');
  const needsFormulaGuard =
    FORMULA_TRIGGER_PREFIXES.some((prefix) => str.startsWith(prefix)) ||
    FORMULA_TRIGGER_PREFIXES.some((prefix) => trimmedStart.startsWith(prefix));

  const safeValue = needsFormulaGuard ? `'${str}` : str;

  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

export function generateProjectTasksCsv(
  projectName: string,
  tasks: TaskItem[],
  members: TeamMember[]
): string {
  const memberById = new Map(members.map((m) => [m.id, m.name]));
  const headers = ['Task Title', 'Assignee', 'Deadline', 'Priority', 'Status', 'Project Name'];

  const rows = tasks.map((task) => {
    const assigneeName = task.assigneeId
      ? (memberById.get(task.assigneeId) ?? 'Unassigned')
      : 'Unassigned';

    return [
      sanitizeCsvCell(task.title),
      sanitizeCsvCell(assigneeName),
      sanitizeCsvCell(task.deadline),
      sanitizeCsvCell(task.priority),
      sanitizeCsvCell(task.status),
      sanitizeCsvCell(projectName),
    ].join(',');
  });

  return [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
}

export function buildCsvFilename(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'getonit-project'}-tasks.csv`;
}
