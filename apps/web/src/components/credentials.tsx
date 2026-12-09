import { CircleAlert, Eye, EyeOff } from 'lucide-react';
import {
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  useState,
} from 'react';
import { Button } from '~/components/ui/primitives';

type Errors = Partial<Record<'email' | 'password' | 'form', string | undefined>>;

const EMAIL = String.raw`[^@\s]+@[^@\s]+\.[^@\s.]{2,}`;
const MIN_PASSWORD = 8;

const fieldError = (el: HTMLInputElement) => {
  if (el.name === 'password') {
    if (!el.value) return 'Enter the password';
    return el.value.length < el.minLength ? `Use at least ${el.minLength} characters` : undefined;
  }
  if (!el.value.trim()) return 'Enter your email';
  return el.validity.valid ? undefined : 'Enter a full email, like name@example.com';
};

export const serverError = (err: Error) =>
  err instanceof TypeError ? 'Could not reach the server. Try again.' : err.message;

export function FormError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="auth-alert">
      <CircleAlert />
      <span>{children}</span>
    </div>
  );
}

function Field({
  name,
  label,
  error,
  children,
  ...input
}: {
  name: 'email' | 'password';
  label: string;
  error: string | undefined;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="auth-field">
      <label htmlFor={name}>{label}</label>
      <div className="relative">
        <input
          {...input}
          id={name}
          name={name}
          className="field"
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${name}-note` : undefined}
        />
        {children}
      </div>
      {error && (
        <div id={`${name}-note`} className="err">
          <CircleAlert />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

/** Email and password; `fresh` sets a new password, so it asks for 8+ characters. */
export function Credentials({
  action,
  pending,
  passwordLabel,
  fresh = false,
  email,
  onSubmit,
}: {
  action: string;
  pending: string;
  passwordLabel: string;
  fresh?: boolean;
  email?: string | undefined;
  onSubmit: (email: string, password: string) => Promise<void>;
}) {
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const mark = (el: HTMLInputElement) => setErrors((e) => ({ ...e, [el.name]: fieldError(el) }));
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const inputs = [...e.currentTarget.querySelectorAll('input')];
    const bad = inputs.filter(fieldError);
    setErrors(Object.fromEntries(bad.map((el) => [el.name, fieldError(el)])));
    if (bad[0]) return bad[0].focus();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await onSubmit(String(form.get('email')).trim(), String(form.get('password')));
    } catch (err) {
      setErrors({ form: serverError(err as Error) });
    }
    setBusy(false);
  };
  const events = {
    onBlur: (e: FocusEvent<HTMLInputElement>) => e.target.value && mark(e.target),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      if (errors[e.target.name as keyof Errors] || errors.form) {
        setErrors({ ...errors, form: undefined, [e.target.name]: fieldError(e.target) });
      }
    },
  };
  return (
    <form method="post" noValidate onSubmit={submit} className="auth-form">
      <Field
        name="email"
        label="Email"
        type="email"
        pattern={EMAIL}
        placeholder="name@example.com"
        autoComplete="username"
        defaultValue={email}
        error={errors.email}
        {...events}
      />
      <Field
        name="password"
        label={passwordLabel}
        type={shown ? 'text' : 'password'}
        autoComplete={fresh ? 'new-password' : 'current-password'}
        minLength={fresh ? MIN_PASSWORD : 0}
        maxLength={128}
        error={errors.password}
        {...events}
      >
        <button
          type="button"
          className="auth-eye"
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </Field>
      {fresh && !errors.password && (
        <div className="auth-note">At least {MIN_PASSWORD} characters.</div>
      )}
      {errors.form && <FormError>{errors.form}</FormError>}
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? pending : action}
      </Button>
    </form>
  );
}
