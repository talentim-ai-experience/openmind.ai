import type { AgentAttributionChipProps } from './agent-attribution-chip.types';

export type { AgentAttributionChipProps } from './agent-attribution-chip.types';

export function AgentAttributionChip({
  name,
  roleTag,
  className,
}: AgentAttributionChipProps) {
  return (
    <header
      className={['agent-attribution-chip', className]
        .filter(Boolean)
        .join(' ')}
    >
      <bdi>{name}</bdi> <span aria-hidden="true">•</span> <bdi>{roleTag}</bdi>
    </header>
  );
}
