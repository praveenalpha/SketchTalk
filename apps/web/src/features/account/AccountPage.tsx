import { useEffect, useState } from 'react';
import { Brand } from '../../components/Brand';
import { useAuth } from '../auth/AuthProvider';
import { cancelAccountDeletion, getAccountDeletionStatus, ProjectsApiError, requestAccountDeletion, type AccountDeletionStatus } from '../dashboard/projectsApi';
import './account.css';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(date);
}

export function AccountPage() {
  const { user, signOut } = useAuth();
  const [status, setStatus] = useState<AccountDeletionStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!user) return;
      try { const value = await getAccountDeletionStatus(await user.getIdToken()); if (!cancelled) setStatus(value); }
      catch (cause: unknown) { if (!cancelled) setError(cause instanceof ProjectsApiError ? cause.message : 'Account settings could not be loaded.'); }
      finally { if (!cancelled) setIsLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [user]);

  const handleRequest = async () => {
    if (!user || !window.confirm('Schedule your account for permanent deletion? You can cancel during the 30-day grace period.')) return;
    setIsSaving(true); setError(null); setMessage(null);
    try {
      setStatus(await requestAccountDeletion(await user.getIdToken()));
      setMessage('Your account is scheduled for deletion. You can cancel any time during the 30-day grace period.');
    } catch (cause: unknown) { setError(cause instanceof ProjectsApiError ? cause.message : 'The deletion request could not be saved.'); }
    finally { setIsSaving(false); }
  };

  const handleCancel = async () => {
    if (!user || !window.confirm('Cancel the account deletion request and restore normal access?')) return;
    setIsSaving(true); setError(null); setMessage(null);
    try {
      await cancelAccountDeletion(await user.getIdToken());
      setStatus({ status: 'active', requestedAt: null, purgeAfter: null });
      setMessage('Account deletion cancelled. Your account is active again.');
    } catch (cause: unknown) { setError(cause instanceof ProjectsApiError ? cause.message : 'The deletion request could not be cancelled.'); }
    finally { setIsSaving(false); }
  };

  const handleSignOut = async () => {
    try { await signOut(); window.location.replace('/'); }
    catch { setError('We could not sign you out. Please try again.'); }
  };

  return (
    <div className="account-settings-page">
      <header className="account-settings-header"><Brand /><a href="/dashboard">← Back to your studio</a></header>
      <main className="account-settings-card">
        <p className="dashboard-eyebrow"><span aria-hidden="true">✦</span> ACCOUNT SETTINGS</p>
        <h1>Your account, your choice.</h1>
        <p className="account-settings-intro">Signed in as {user?.email ?? 'your SketchTalk account'}.</p>
        {isLoading ? <p role="status">Loading account settings…</p> : status && <section aria-labelledby="account-delete-heading">
          <h2 id="account-delete-heading">Delete your account</h2>
          <p>Deleting your account removes your projects, scripts, reviews, plans, generated media, and Firebase sign-in after the grace period.</p>
          <p className="account-settings-retention">Your request can be cancelled for 30 days. After cleanup begins, data and media are permanently removed first; the Firebase Auth account is deleted only after that cleanup succeeds.</p>
          {status.status === 'scheduled' && <p className="account-settings-pending" role="status">Scheduled for {formatDate(status.purgeAfter)}. Normal SketchTalk access is paused while deletion is pending.</p>}
          {status.status === 'processing' && <p className="account-settings-pending" role="status">Account cleanup has started. This request can no longer be cancelled.</p>}
          {status.status === 'active' && <button className="account-settings-danger" type="button" onClick={() => void handleRequest()} disabled={isSaving}>{isSaving ? 'Scheduling…' : 'Schedule account deletion'}</button>}
          {status.status === 'scheduled' && <button className="account-settings-cancel" type="button" onClick={() => void handleCancel()} disabled={isSaving}>{isSaving ? 'Saving…' : 'Cancel deletion request'}</button>}
          {status.status === 'processing' && <button className="account-settings-danger" type="button" disabled>Deletion is being processed</button>}
        </section>}
        {error && <p className="account-settings-error" role="alert">{error}</p>}
        {message && <p className="account-settings-success" role="status">{message}</p>}
        <button className="account-settings-signout" type="button" onClick={() => void handleSignOut()}>Sign out</button>
      </main>
    </div>
  );
}
