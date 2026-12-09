import { AGENT_TYPING_INDICATOR_COPY } from './agent-typing-indicator.copy';
import type { AgentTypingIndicatorProps } from './agent-typing-indicator.types';

export type { AgentTypingIndicatorProps } from './agent-typing-indicator.types';

export function AgentTypingIndicator({
  agentName,
  role,
  avatarUrl,
}: AgentTypingIndicatorProps) {
  const status = AGENT_TYPING_INDICATOR_COPY.typing(agentName);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={status}
      className="flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--user,#efedf5)] p-4 text-[var(--ink,#29272f)]"
    >
      {avatarUrl && (
        <img
          src={avatarUrl}
          alt=""
          className="h-10 w-10 rounded-full object-cover"
        />
      )}
      <bdi className="min-w-0 break-words font-medium">{agentName}</bdi>
      {role && (
        <bdi className="rounded-md border border-[#9b8dbc] px-2 py-1 text-sm">
          {role}
        </bdi>
      )}
      <span className="text-sm text-[var(--muted,#6c647b)]" dir="auto">
        {status}
      </span>
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
      </span>
    </div>
  );
}
