export type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW';

export type TaskStatus = 'Pending' | 'Ongoing' | 'Completed';

export type HealthStatus = 'ON_TRACK' | 'AT_RISK' | 'DELAYED';

export type SyncMode = 'local_demo' | 'cloud_synced' | 'cloud_syncing' | 'cloud_error';

export interface Project {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  memberUids: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  projectId: string;
  name: string;
  role: string;
  initials: string;
  avatarColor: string;
  portalToken: string;
  createdAt: string;
}

export type MemberUpdateStatusTag = 'ON_TRACK' | 'BLOCKED' | 'MILESTONE';

export interface MemberUpdate {
  id: string;
  projectId: string;
  memberId: string;
  memberName: string;
  memberInitials: string;
  memberAvatarColor: string;
  taskId: string | null;
  taskTitle: string | null;
  statusTag: MemberUpdateStatusTag;
  message: string;
  createdAt: string;
}

export type ChatChannelType = 'group' | 'dm';

export interface ChatParticipant {
  id: string; // 'admin' or TeamMember.id
  name: string;
  role: string;
  initials: string;
  avatarColor: string;
  isAdmin?: boolean;
}

export interface ChatMessage {
  id: string;
  projectId: string;
  threadId: string; // 'group' or 'dm:<idA>:<idB>'
  channelType: ChatChannelType;
  senderId: string;
  senderName: string;
  senderInitials: string;
  senderAvatarColor: string;
  recipientId: string | null;
  text: string;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  projectId: string;
  title: string;
  assigneeId: string | null;
  deadline: string; // YYYY-MM-DD
  priority: TaskPriority;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedTaskRaw {
  title: string;
  suggestedAssignee: string | null;
  deadline: string | null;
  priority: TaskPriority;
  uncertainty: string | null;
}

export type AssigneeConfidence = 'matched' | 'ambiguous' | 'unassigned';

export interface ParsedTaskCandidate {
  tempId: string;
  title: string;
  suggestedAssigneeName: string | null;
  matchedMemberId: string | null;
  assigneeConfidence: AssigneeConfidence;
  uncertaintyReason: string | null;
  deadline: string; // YYYY-MM-DD
  priority: TaskPriority;
  status: TaskStatus;
  selected: boolean;
}

export interface ProjectAuditResult {
  health: HealthStatus;
  summary: string;
  warnings: string[];
  risks: string[];
  recommendedAction: string;
  generatedAt: string;
  source: 'gemini' | 'manual_fallback';
}

export interface MemberWorkload {
  memberId: string | null;
  name: string;
  role: string;
  initials: string;
  avatarColor: string;
  total: number;
  pending: number;
  ongoing: number;
  completed: number;
  overdue: number;
}

export interface ProjectMetrics {
  total: number;
  pending: number;
  ongoing: number;
  completed: number;
  overdue: number;
  completionPercent: number;
  workloadByMember: MemberWorkload[];
  unassignedWorkload: MemberWorkload | null;
}

export interface AuthUserSummary {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  isDemoGuest: boolean;
}
