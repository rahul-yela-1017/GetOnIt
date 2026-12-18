import type {
  ChatMessage,
  ChatParticipant,
  MemberUpdate,
  Project,
  TaskItem,
  TeamMember,
} from '../types/domain';
import type {
  ChatMessageInput,
  MemberInput,
  MemberUpdateInput,
  ProjectInput,
  TaskInput,
} from '../schemas/validation';
import type { WorkspaceSnapshot } from '../data/seedData';

export interface DataStoreAdapter {
  readonly mode: 'local' | 'cloud';
  loadWorkspace(userId: string): Promise<WorkspaceSnapshot>;
  createProject(userId: string, input: ProjectInput): Promise<Project>;
  updateProject(projectId: string, input: ProjectInput): Promise<Project>;
  deleteProject(projectId: string): Promise<void>;
  addMember(projectId: string, input: MemberInput): Promise<TeamMember>;
  removeMember(projectId: string, memberId: string): Promise<void>;
  createTask(projectId: string, input: TaskInput): Promise<TaskItem>;
  updateTask(projectId: string, taskId: string, input: TaskInput): Promise<TaskItem>;
  deleteTask(projectId: string, taskId: string): Promise<void>;
  batchCreateTasks(projectId: string, inputs: TaskInput[]): Promise<TaskItem[]>;
  submitMemberUpdate(
    projectId: string,
    member: TeamMember,
    input: MemberUpdateInput,
    taskTitle: string | null
  ): Promise<MemberUpdate>;
  sendChatMessage(
    projectId: string,
    sender: ChatParticipant,
    input: ChatMessageInput
  ): Promise<ChatMessage>;
}
