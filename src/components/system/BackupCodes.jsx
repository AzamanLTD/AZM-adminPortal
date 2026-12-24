// Backup codes for the admin's own authenticator (System config): how many are
// left, and a new set.
//
//   GET  /api/security/2fa/backup-codes   { authenticatorOn, left, total }
//   POST /api/security/2fa/backup-codes   { token } -> the ten codes, once
//
// The codes live only in the page while they are on screen. A server without
// the route shows nothing here.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import api from '@/lib/api';
import { Copy, Download } from '@/components/icons';
import { Button, Field, Input, Skel } from '@/components/forge';
import { Failed } from '@/components/kit';
import { readBackupCodes, readBackupCodesLeft } from '@/lib/readers/system';

export const BACKUP_CODES_KEY = ['config', 'backup-codes'];
const FEW = 3;

/** @param {string[]} codes */
export const fileText = (codes) => `Azaman backup codes\n\nEach code signs you in once when you do not have your authenticator.\nKeep them somewhere only you can reach.\n\n${codes.join('\n')}\n`;

/** @param {string[]} codes */
function save(codes) {
  const url = URL.createObjectURL(new Blob([fileText(codes)], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'azaman-backup-codes.txt' });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** The codes, shown once. @param {{ codes: string[], onKept: () => void }} props */
export function CodesOnce({ codes, onKept }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast.success('Backup codes copied.');
    } catch {
      toast.error('Your browser did not allow copying. Download them or write them down.');
    }
  };
  return (
    <div className="i-stack" data-testid="backup-codes-once">
      <p className="i-text" style={{ margin: 0 }}>Keep these somewhere safe. Each one signs you in once when you do not have your authenticator. They are not shown again.</p>
      <ul aria-label="Backup codes" style={{ listStyle: 'none', margin: 0, padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, borderRadius: 'var(--r2)', background: 'var(--surface-sunk)' }}>
        {codes.map((code) => <li key={code} className="i-code" style={{ color: 'var(--text)', userSelect: 'all' }}>{code}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button icon={Copy} onClick={copy}>Copy</Button>
        <Button icon={Download} onClick={() => save(codes)}>Download</Button>
        <Button onClick={onKept}>I have kept them</Button>
      </div>
    </div>
  );
}

/** For an authenticator that is on. @param {{ onMade: (codes: string[]) => void }} props */
export default function BackupCodes({ onMade }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: BACKUP_CODES_KEY,
    queryFn: async () => {
      let answer;
      try {
        answer = await api.twoFactor.backupCodes();
      } catch (e) {
        if (e.statusCode === 404) return { offered: false, left: null };
        throw e;
      }
      const left = readBackupCodesLeft(answer);
      if (left == null) throw new Error('The server sent backup codes this page could not read.');
      return { offered: true, left };
    },
    retry: false,
  });
  const [token, setToken] = useState('');
  const make = useMutation({
    mutationFn: async () => {
      const codes = readBackupCodes(await api.twoFactor.makeBackupCodes(token));
      if (!codes) throw new Error('The server did not send the new codes. Make them again.');
      return codes;
    },
    onSuccess: (codes) => { onMade(codes); toast.success('New backup codes made.'); },
    onError: (e) => toast.error(e.message || 'The codes could not be made.'),
    onSettled: () => { setToken(''); qc.invalidateQueries({ queryKey: BACKUP_CODES_KEY }); },
  });

  if (q.isLoading) return <Skel h={60} />;
  if (q.isError) return <Failed inline testId="backup-codes-failed" title="Your backup codes could not be loaded just now." onRetry={() => q.refetch()} />;
  if (!q.data.offered) return null;
  const { left } = q.data;
  return (
    <section aria-label="Backup codes" className="i-stack">
      <p className="i-text" style={{ margin: 0 }}>
        {left === 0 ? 'You have no backup codes. Without them, losing your authenticator can lock you out.'
          : `You have ${left} backup ${left === 1 ? 'code' : 'codes'} left. Each one signs you in once when you do not have your authenticator.${left <= FEW ? ' Make new ones soon.' : ''}`}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={left === 0 ? 'A current code, to make backup codes' : 'A current code, to make new ones. The old ones stop working.'} className="min-w-[220px] flex-1 sm:max-w-[320px]">
          {({ id }) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={token} placeholder="123456" onChange={(e) => setToken(e.target.value.replace(/\D/g, ''))} />}
        </Field>
        <Button loading={make.isPending} disabled={token.length !== 6} onClick={() => make.mutate()}>{left === 0 ? 'Make backup codes' : 'Make new ones'}</Button>
      </div>
    </section>
  );
}
