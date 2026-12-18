import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Hash, MessageSquare, Send, User } from 'lucide-react';
import type { ChatChannelType, ChatMessage, ChatParticipant } from '../types/domain';
import { chatMessageInputSchema, type ChatMessageInput } from '../schemas/validation';
import { filterMessagesForThread, getThreadIdForSelection } from '../utils/chatUtils';

interface ChatBoxProps {
  currentActorId: string;
  participants: ChatParticipant[];
  messages: ChatMessage[];
  onlineActorIds: string[];
  isConnected: boolean;
  initialChannelType?: ChatChannelType;
  initialRecipientId?: string | null;
  onSendMessage: (input: ChatMessageInput) => Promise<void>;
  compact?: boolean;
}

export function ChatBox({
  currentActorId,
  participants,
  messages,
  onlineActorIds,
  isConnected,
  initialChannelType = 'group',
  initialRecipientId = null,
  onSendMessage,
  compact = false,
}: ChatBoxProps) {
  const [channelType, setChannelType] = useState<ChatChannelType>(initialChannelType);
  const [recipientId, setRecipientId] = useState<string | null>(initialRecipientId);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setChannelType(initialChannelType);
    setRecipientId(initialRecipientId);
  }, [initialChannelType, initialRecipientId]);

  const otherParticipants = useMemo(
    () => participants.filter((p) => p.id !== currentActorId),
    [participants, currentActorId]
  );

  // Ensure DM mode always points to a valid recipient
  useEffect(() => {
    if (channelType === 'dm') {
      const stillValid = recipientId && otherParticipants.some((p) => p.id === recipientId);
      if (!stillValid) {
        if (otherParticipants.length > 0) {
          setRecipientId(otherParticipants[0].id);
        } else {
          setChannelType('group');
          setRecipientId(null);
        }
      }
    }
  }, [channelType, recipientId, otherParticipants]);

  const activeMessages = useMemo(
    () => filterMessagesForThread(messages, currentActorId, channelType, recipientId),
    [messages, currentActorId, channelType, recipientId]
  );

  const activeRecipient = useMemo(
    () => (recipientId ? participants.find((p) => p.id === recipientId) ?? null : null),
    [participants, recipientId]
  );

  const messageCountsByThread = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of messages) {
      counts.set(m.threadId, (counts.get(m.threadId) ?? 0) + 1);
    }
    return counts;
  }, [messages]);

  useEffect(() => {
    if (typeof listEndRef.current?.scrollIntoView === 'function') {
      listEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeMessages.length, channelType, recipientId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = chatMessageInputSchema.safeParse({
      channelType,
      recipientId: channelType === 'dm' ? recipientId : null,
      text: draft,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a message first.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      await onSendMessage(parsed.data);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const onlineSet = useMemo(() => new Set(onlineActorIds), [onlineActorIds]);

  return (
    <div
      data-testid="team-chatbox"
      className={`flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white ${
        compact ? 'h-[480px]' : 'h-[540px]'
      }`}
    >
      {/* Chat Header */}
      <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          <span className="text-sm font-bold text-[#0F172A]">
            {channelType === 'group'
              ? 'Team Group Chat'
              : `Direct Chat · ${activeRecipient?.name ?? 'Member'}`}
          </span>
        </div>
        <span className="text-[11px] font-medium text-slate-500">
          {isConnected ? 'Live WebSocket' : 'Synced'}
        </span>
      </div>

      {/* Body: Channel Sidebar + Conversation */}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        {/* Channels & Direct Messages Selector */}
        <nav
          aria-label="Chat channels and direct messages"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#E2E8F0] bg-[#F8FAFC] p-2 sm:w-48 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
        >
          <p className="hidden px-2 pt-1 text-[11px] font-semibold text-slate-500 sm:block">
            Group Channel
          </p>
          <button
            type="button"
            onClick={() => {
              setChannelType('group');
              setRecipientId(null);
            }}
            aria-pressed={channelType === 'group'}
            className={`flex h-9 shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              channelType === 'group'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Team Group</span>
            </span>
            <span className="font-mono text-[11px] tabular-nums opacity-85">
              {messageCountsByThread.get('group') ?? 0}
            </span>
          </button>

          <p className="hidden px-2 pt-3 text-[11px] font-semibold text-slate-500 sm:block">
            Direct Messages
          </p>
          {otherParticipants.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-slate-400">Add members to DM</p>
          ) : (
            otherParticipants.map((p) => {
              const dmThreadId = getThreadIdForSelection(currentActorId, 'dm', p.id);
              const count = messageCountsByThread.get(dmThreadId) ?? 0;
              const isSelected = channelType === 'dm' && recipientId === p.id;
              const isOnline = onlineSet.has(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setChannelType('dm');
                    setRecipientId(p.id);
                  }}
                  aria-pressed={isSelected}
                  className={`flex h-9 shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#2563EB] text-white font-semibold'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.initials}
                    </span>
                    <span className="truncate max-w-[96px]">{p.name}</span>
                  </span>
                  <span className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    {isOnline && (
                      <span
                        title="Online now"
                        aria-label="Online"
                        className={`h-1.5 w-1.5 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-[#16A34A]'
                        }`}
                      />
                    )}
                    <span className="opacity-80">{count}</span>
                  </span>
                </button>
              );
            })
          )}
        </nav>

        {/* Thread Messages & Composer */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {activeMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
                <User className="mb-2 h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="font-medium text-slate-700">
                  {channelType === 'group'
                    ? 'No messages in Team Group yet'
                    : `Start a 1-on-1 conversation with ${activeRecipient?.name ?? 'teammate'}`}
                </p>
                <p className="mt-1">Messages deliver live to connected teammates.</p>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isOwn = msg.senderId === currentActorId;
                const timeLabel = new Date(msg.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div
                    key={msg.id}
                    data-testid={`chat-msg-${msg.id}`}
                    className={`flex gap-2.5 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                      style={{ backgroundColor: msg.senderAvatarColor }}
                    >
                      {msg.senderInitials}
                    </span>
                    <div
                      className={`max-w-[78%] rounded-xl px-3 py-2 text-sm ${
                        isOwn
                          ? 'bg-[#2563EB] text-white'
                          : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A]'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-2 text-[11px] ${
                          isOwn ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        <span className="font-semibold">
                          {isOwn ? 'You' : msg.senderName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{timeLabel}</span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-3"
            noValidate
          >
            {error && (
              <p role="alert" className="mb-1.5 text-xs font-medium text-[#DC2626]">
                {error}
              </p>
            )}
            <div className="flex items-center gap-2">
              <label htmlFor="chat-message-input" className="sr-only">
                Message
              </label>
              <input
                id="chat-message-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  channelType === 'group'
                    ? 'Message everyone in Team Group...'
                    : `Message ${activeRecipient?.name ?? 'teammate'} privately...`
                }
                className="h-10 flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <button
                type="submit"
                disabled={sending}
                aria-label="Send message"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
