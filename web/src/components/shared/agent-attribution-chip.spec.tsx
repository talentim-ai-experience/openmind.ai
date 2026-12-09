// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgentAttributionChip } from './agent-attribution-chip';

describe('AgentAttributionChip', () => {
  it('renders the name and professional role in a semantic header', () => {
    const { container } = render(
      <article>
        <AgentAttributionChip name="Elena Rostova" roleTag="Lead Architect" />
      </article>,
    );

    const header = container.querySelector('article > header');
    expect(header?.textContent).toBe('Elena Rostova • Lead Architect');
    expect(screen.getByText('Elena Rostova').tagName).toBe('BDI');
    expect(screen.getByText('Lead Architect').tagName).toBe('BDI');
    expect(screen.getByText('•').getAttribute('aria-hidden')).toBe('true');
  });

  it('retains long names and accepts an additional class', () => {
    const name = 'Dr. Jean-Baptiste Montgomery-Smith'.repeat(10);
    const { container } = render(
      <AgentAttributionChip name={name} roleTag="Counsel" className="extra" />,
    );

    expect(screen.getByText(name)).toBeTruthy();
    expect(
      container.querySelector('.agent-attribution-chip.extra'),
    ).toBeTruthy();
  });
});
