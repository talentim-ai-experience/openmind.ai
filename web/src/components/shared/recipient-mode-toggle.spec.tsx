// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RecipientModeToggle } from './recipient-mode-toggle';

afterEach(cleanup);

describe('RecipientModeToggle', () => {
  it('exposes a labeled radio group with one checked option and one tab stop', () => {
    const { rerender } = render(
      <RecipientModeToggle value="direct" onChange={vi.fn()} />,
    );
    expect(
      screen.getByRole('radiogroup', { name: 'Message recipient' }),
    ).toBeTruthy();
    const direct = screen.getByRole('radio', { name: 'Direct' });
    const all = screen.getByRole('radio', { name: 'All' });
    expect(direct.getAttribute('aria-checked')).toBe('true');
    expect(all.getAttribute('aria-checked')).toBe('false');
    expect(direct.tabIndex).toBe(0);
    expect(all.tabIndex).toBe(-1);
    rerender(<RecipientModeToggle value="all" onChange={vi.fn()} />);
    expect(direct.getAttribute('aria-checked')).toBe('false');
    expect(all.getAttribute('aria-checked')).toBe('true');
    expect(direct.tabIndex).toBe(-1);
    expect(all.tabIndex).toBe(0);
  });

  it('requests a selection on click while leaving the value controlled by the parent', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RecipientModeToggle value="direct" onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(onChange).toHaveBeenCalledWith('all');
    expect(
      screen
        .getByRole('radio', { name: 'Direct' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    rerender(<RecipientModeToggle value="all" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Direct' }));
    expect(onChange).toHaveBeenLastCalledWith('direct');
  });

  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])(
    'moves focus and cycles selection with %s',
    (key) => {
      const onChange = vi.fn();
      const { rerender } = render(
        <RecipientModeToggle value="direct" onChange={onChange} />,
      );
      const direct = screen.getByRole('radio', { name: 'Direct' });
      const all = screen.getByRole('radio', { name: 'All' });
      direct.focus();
      fireEvent.keyDown(direct, { key });
      expect(document.activeElement).toBe(all);
      expect(onChange).toHaveBeenLastCalledWith('all');
      rerender(<RecipientModeToggle value="all" onChange={onChange} />);
      fireEvent.keyDown(all, { key });
      expect(document.activeElement).toBe(direct);
      expect(onChange).toHaveBeenLastCalledWith('direct');
    },
  );

  it.each([' ', 'Enter'])('selects the focused option with %s', (key) => {
    const onChange = vi.fn();
    render(<RecipientModeToggle value="direct" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('radio', { name: 'All' }), { key });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith('all');
  });

  it('disables both options and prevents interactions', () => {
    const onChange = vi.fn();
    render(<RecipientModeToggle value="direct" onChange={onChange} disabled />);
    const direct = screen.getByRole('radio', {
      name: 'Direct',
    }) as HTMLButtonElement;
    const all = screen.getByRole('radio', { name: 'All' }) as HTMLButtonElement;
    expect(direct.disabled).toBe(true);
    expect(all.disabled).toBe(true);
    fireEvent.click(all);
    fireEvent.keyDown(direct, { key: 'ArrowRight' });
    fireEvent.keyDown(all, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });
});
