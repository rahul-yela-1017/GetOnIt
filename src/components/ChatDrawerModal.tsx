import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { ChatChannelType, ChatMessage, ChatParticipant, Project } from '../types/domain';
import type { ChatMessageInput } from '../schemas/validation';
import { ChatBox } from './ChatBox';

interface ChatDrawerModalProps {
  isOpen: boolean;
  project: Project;
  currentActorId: string;
  participants: ChatParticipant[];
  messages: ChatMessage[];
  onlineActorIds: string[];
  isConnected: boolean;
  initialChannelType: ChatChannelType;
  initialRecipientId: string | null;
  onClose: () => void;
  onSendMessage: (input: ChatMessageInput) => Promise<void>;
}

export function ChatDrawerModal({
  isOpen,
  project,
  currentActorId,
  participants,
  messages,
  onlineActorIds,
  isConnected,
  initialChannelType,
  initialRecipientId,
  onClose,
  onSendMessage,
}: ChatDrawerModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-drawer-title"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#E2E8F0] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <div>
            <h2 id="chat-drawer-title" className="text-base font-bold text-[#0F172A]">
              Team &amp; Direct Chat
            </h2>
            <p className="text-xs text-slate-500">{project.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team chat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <ChatBox
            currentActorId={currentActorId}
            participants={participants}
            messages={messages}
            onlineActorIds={onlineActorIds}
            isConnected={isConnected}
            initialChannelType={initialChannelType}
            initialRecipientId={initialRecipientId}
            onSendMessage={onSendMessage}
          />
        </div>
      </div>
    </div>
  );
}
