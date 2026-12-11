import { ChartNoAxesColumn, MessageSquare, Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from './api';
import { useFolio } from './store';
import type { ApiMessage, Profile } from './types';
import { Art, Button, ButtonLink, PublicLayout } from './ui';

const copy = {
  login: ['Welcome back', 'Sign in to your Folio workspace.', 'Sign in'],
  register: ['Create your workspace', 'Start with your name and work email.', 'Create account'],
  forgot: ['Reset your password', 'Enter your email to request a reset link.', 'Send reset link'],
  resend: ['Verify your email', 'Enter your email to request a new verification link.', 'Send verification link'],
  reset: ['Choose a new password', 'Use at least 12 characters.', 'Update password'],
  verify: ['Verify your email', 'Activate your Folio account to get started.', 'Verify email'],
};
type Mode = keyof typeof copy;

export function Landing() {
  const user = useFolio(state => state.user);
  if (user) return <Navigate to="/workspace" replace />;
  return <PublicLayout actions={<><ButtonLink to="/login" variant="quiet">Sign in</ButtonLink><ButtonLink to="/register" variant="primary">Create account</ButtonLink></>}>
    <main><section className="landing-hero"><div><span className="eyebrow">Document intelligence</span><h1>Turn documents into dashboards.</h1>
      <p>Upload reports, proposals, and spreadsheets. Folio extracts the information that matters and keeps every finding linked to its source.</p>
      <ButtonLink to="/register" icon={Plus} variant="primary">Create your workspace</ButtonLink></div><Art /></section>
      <section className="landing-features">{[
        { icon: Upload, label: 'Upload', detail: 'Bring PDFs, Office files, CSVs, text, or scans into one workspace.' },
        { icon: ChartNoAxesColumn, label: 'Explore', detail: 'See metrics, tables, and deadlines drawn from each document.' },
        { icon: MessageSquare, label: 'Ask questions', detail: 'Find relevant passages and compare documents you can access.' },
      ].map(({ icon: Icon, label, detail }) => <article key={label}><Icon size={24} className="icon" aria-hidden /><h2>{label}</h2><p>{detail}</p></article>)}</section>
    </main>
  </PublicLayout>;
}

export function AuthPage({ mode }: { mode: Mode }) {
  const { token } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const config = useFolio(state => state.config);
  const setUser = useFolio(state => state.setUser);
  const [message, setMessage] = useState<ApiMessage>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [title, description, submit] = copy[mode];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (token) data.token = token;
    setError('');
    setMessage(undefined);
    setPending(true);
    try {
      if (mode === 'login') {
        const user = await api<Profile>('/auth/login', { method: 'POST', data });
        setUser(user);
        navigate(location.state?.from || '/workspace', { replace: true });
      } else {
        setMessage(await api<ApiMessage>('/auth/' + mode, { method: 'POST', data }));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  const googleError = location.search.includes('google=') ? 'Google sign-in failed. If you already have an email account, sign in with your password.' : '';
  return <PublicLayout><main className="auth-layout"><section className="auth-card">
    <h1>{title}</h1><p>{description}</p>
    <div aria-live="polite">{(error || googleError) && <p className="error-block">{error || googleError}</p>}
      {message && <><p className="success-block">{message.message}</p>
        {message.development_link && <ButtonLink external to={message.development_link}>Open local account link</ButtonLink>}</>}</div>
    {!(message && (mode === 'reset' || mode === 'verify')) && <form onSubmit={handleSubmit} className="stack mt-3">
      {mode === 'register' && <label>Full name<input name="name" required autoComplete="name" maxLength={100} /></label>}
      {!['reset', 'verify'].includes(mode) && <label>Email address<input type="email" name="email" required autoComplete="email" maxLength={254} /></label>}
      {['login', 'register', 'reset'].includes(mode) && <label>Password<input type="password" name="password" required
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? undefined : 12} maxLength={256} /></label>}
      <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Please wait…' : submit}</Button>
    </form>}
    {config.google && ['login', 'register'].includes(mode) && <><div className="auth-separator">or</div>
      <ButtonLink to="/api/auth/google" external>Continue with Google</ButtonLink></>}
    <div className="auth-links">{mode === 'login' ?
      <><Link to="/forgot">Forgot password?</Link><Link to="/resend">Resend verification</Link><Link to="/register">Create account</Link></> :
      <Link to="/login">Back to sign in</Link>}</div>
  </section></main></PublicLayout>;
}
