import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { Button, Input } from '../../../components/system';
import { useSession } from '../hooks/use-session';
import type { AuthInput } from '../types/auth';
import { AUTH_COPY as COPY } from '../constants/copy';
export function AuthForm() {
  const [signup, setSignup] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AuthInput>();
  const { signIn } = useSession();
  return (
    <div className="auth-form">
      <h2>{signup ? COPY.signup : COPY.login}</h2>
      <form
        onSubmit={handleSubmit((input) => signIn.mutate({ input, signup }))}
      >
        {signup && (
          <label>
            {COPY.fullName}
            <Input
              aria-label={COPY.fullName}
              aria-invalid={errors.fullName ? true : undefined}
              autoComplete="name"
              maxLength={255}
              {...register('fullName')}
            />
          </label>
        )}
        <label>
          {COPY.email}
          <Input
            aria-label={COPY.email}
            aria-required="true"
            aria-invalid={errors.email || signIn.isError ? true : undefined}
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            {...register('email', { required: true })}
          />
        </label>
        <label>
          {COPY.password}
          <Input
            aria-label={COPY.password}
            aria-required="true"
            aria-invalid={errors.password || signIn.isError ? true : undefined}
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={signup ? 8 : 1}
            maxLength={128}
            {...register('password', { required: true })}
          />
        </label>
        {signup && <p className="field-hint">{COPY.passwordHint}</p>}
        {signIn.isError && (
          <p role="alert" className="error">
            {COPY.error}
          </p>
        )}
        <Button
          className="auth-submit"
          disabled={signIn.isPending}
          type="submit"
        >
          {signIn.isPending
            ? COPY.pending
            : signup
              ? COPY.submitSignup
              : COPY.submitLogin}
        </Button>
      </form>
      <Button
        variant="ghost"
        className="auth-switch"
        onClick={() => {
          setSignup(!signup);
          signIn.reset();
          reset();
        }}
      >
        {signup ? COPY.switchLogin : COPY.switchSignup}
      </Button>
    </div>
  );
}
