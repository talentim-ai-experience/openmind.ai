// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgentTypingIndicator } from './agent-typing-indicator';

describe('AgentTypingIndicator', () => {
  it('announces the named agent and renders the optional role and avatar', () => {
    render(
      <AgentTypingIndicator
        agentName="Compliance Specialist"
        role="Specialist"
        avatarUrl="/avatar.png"
      />,
    );

    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-label')).toBe(
      'Compliance Specialist is typing',
    );
    expect(screen.getByText('Compliance Specialist').tagName).toBe('BDI');
    expect(screen.getByText('Specialist').tagName).toBe('BDI');
    expect(screen.getByText('Compliance Specialist is typing')).toBeTruthy();
    const avatar = status.querySelector('img');
    expect(avatar?.getAttribute('src')).toBe('/avatar.png');
    expect(avatar?.getAttribute('alt')).toBe('');
  });

  it('works without optional props and disables the decorative animation for reduced motion', () => {
    render(<AgentTypingIndicator agentName="Alex" />);

    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-label')).toBe('Alex is typing');
    expect(status.querySelector('img')).toBeNull();
    const dots = status.querySelectorAll('[aria-hidden="true"] > span');
    expect(dots).toHaveLength(3);
    for (const dot of dots) {
      expect(dot.classList.contains('animate-pulse')).toBe(true);
      expect(dot.classList.contains('motion-reduce:animate-none')).toBe(true);
    }
  });
});
