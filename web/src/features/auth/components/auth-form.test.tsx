// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthForm } from './auth-form';

const signIn = {
  isPending: false,
  isError: false,
  mutate: vi.fn(),
  reset: vi.fn(),
};

vi.mock('../hooks/use-session', () => ({
  useSession: () => ({ signIn }),
}));

afterEach(() => {
  cleanup();
  signIn.isError = false;
  vi.clearAllMocks();
});

describe('AuthForm accessibility attributes', () => {
  it('labels required credential inputs', () => {
    render(<AuthForm />);

    for (const name of ['Email address', 'Password']) {
      const input = screen.getByLabelText(name);
      expect(input.getAttribute('aria-label')).toBe(name);
      expect(input.getAttribute('aria-required')).toBe('true');
      expect(input.getAttribute('aria-invalid')).toBeNull();
    }
  });

  it('labels the optional full-name input in signup mode', () => {
    render(<AuthForm />);
    fireEvent.click(screen.getByRole('button', { name: /create|sign up/i }));

    const input = screen.getByLabelText('Full name');
    expect(input.getAttribute('aria-label')).toBe('Full name');
    expect(input.getAttribute('aria-required')).toBeNull();
  });

  it('marks credentials invalid after an authentication failure', () => {
    signIn.isError = true;
    render(<AuthForm />);

    expect(screen.getByLabelText('Email address').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true');
  });
});
