// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TurnFeedbackButtons } from './turn-feedback-buttons';

afterEach(cleanup);

describe('TurnFeedbackButtons', () => {
  it.each([undefined, null])('renders neutral controls for %s', (value) => {
    render(
      <TurnFeedbackButtons
        value={value}
        onSelect={vi.fn()}
        className="extra"
      />,
    );

    const group = screen.getByRole('group', { name: 'Response feedback' });
    expect(group.classList.contains('extra')).toBe(true);
    expect(within(group).getAllByRole('button')).toHaveLength(2);

    for (const name of ['Thumbs up', 'Thumbs down']) {
      const button = within(group).getByRole('button', {
        name,
        pressed: false,
      });
      expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
      expect(button.classList.contains('turn-feedback-button-active')).toBe(
        false,
      );
      expect(button.getAttribute('type')).toBe('button');
    }
  });

  it.each([
    { value: 'up', active: 'Thumbs up', neutral: 'Thumbs down' },
    { value: 'down', active: 'Thumbs down', neutral: 'Thumbs up' },
  ] as const)(
    'applies the active style for $value',
    ({ value, active, neutral }) => {
      render(<TurnFeedbackButtons value={value} onSelect={vi.fn()} />);

      const activeButton = screen.getByRole('button', {
        name: active,
        pressed: true,
      });
      const neutralButton = screen.getByRole('button', {
        name: neutral,
        pressed: false,
      });
      expect(
        activeButton.classList.contains('turn-feedback-button-active'),
      ).toBe(true);
      expect(
        neutralButton.classList.contains('turn-feedback-button-active'),
      ).toBe(false);
    },
  );

  it('reports each selected rating', () => {
    const onSelect = vi.fn();
    render(<TurnFeedbackButtons onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: 'Thumbs up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thumbs down' }));

    expect(onSelect.mock.calls).toEqual([['up'], ['down']]);
  });

  it('disables both controls and blocks selection', () => {
    const onSelect = vi.fn();
    render(<TurnFeedbackButtons value="up" onSelect={onSelect} disabled />);

    for (const button of screen.getAllByRole<HTMLButtonElement>('button')) {
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }

    expect(onSelect).not.toHaveBeenCalled();
  });
});
