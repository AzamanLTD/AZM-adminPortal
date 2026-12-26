import { useState } from 'react';
import { apiRequest } from '@/lib/api';
import { Button, Card, CardBody } from '@/components/forge';
import { useRights } from '@/components/compliance/useRights';

export default function ShopAccounts() {
  const rights = useRights();
  if (!rights.can('users.kyc_approve')) return null;
  return <AccountQueue canRevoke={rights.can('users.kyc_reject')} />;
}

function AccountQueue({canRevoke}) {
  const [accounts,setAccounts] = useState(null);
  const [page,setPage] = useState(0);
  const [more,setMore] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  async function load(action,nextPage=0) {
    if (busy) return;
    setBusy(true);
    setError(false);
    setAccounts(null);
    try {
      if (action) await apiRequest('/api/admin/shop-accounts/'+action,{method:'POST',body:'{}'});
      const data = await apiRequest('/api/admin/shop-accounts?page='+nextPage);
      if (!Array.isArray(data.accounts)) throw new Error('Missing accounts');
      setPage(nextPage);
      setMore(data.more);
      setAccounts(data.accounts);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <Card className="mb-3"><CardBody className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-[260px]">
        <h3 className="i-h3">Shop receiving accounts</h3>
        <p className="mt-1 text-[14px] leading-[1.45] text-[var(--text-3)]">Verify the provider, receiving number and account holder against the merchant’s authorisation. Approval covers this account version across orders.</p>
      </div>
      <Button disabled={busy} onClick={()=>accounts ? setAccounts(null) : load()}>{accounts?'Hide accounts':'Review accounts'}</Button>
    </div>
    {error && <p role="alert">Could not verify account status. Refresh before retrying.</p>}
    {accounts && page>0 && <Button onClick={()=>load(null,page-1)}>Previous accounts</Button>}
    {accounts && more && <Button onClick={()=>load(null,page+1)}>Next accounts</Button>}
    {accounts?.length===0 && <p>No receiving accounts to review.</p>}
    {accounts?.map(a => <AccountRow key={a.business + '/' + a.revision}
      account={a} canRevoke={canRevoke} busy={busy} onReview={load} />)}
  </CardBody></Card>;
}

export function AccountRow({account: a, canRevoke, busy, onReview}) {
  const [open, setOpen] = useState(false);
  const method = a.method;
  const number = String(method?.accountNumber || '');
  const complete = Boolean(a.business && a.revision && method?.accountName &&
    method.provider && number && ['MOMO', 'BANK'].includes(method.channel));
  const mayReview = complete && (a.approved === false || (a.approved === true && canRevoke));
  const suffix = number.length > 4 ? ' ending in ' + number.slice(-4) : '';
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary style={{minHeight:48, cursor:'pointer', paddingBlock:12}}>
      {a.businessName} &middot; {a.bizId} &middot; {a.approved ? 'Approved' : 'Pending'}
      {complete && <> &middot; {method.provider}{suffix}</>}
    </summary>
    {open && <form onSubmit={event => {
      event.preventDefault();
      if (!mayReview || busy) return;
      onReview(encodeURIComponent(a.business)+'/'+encodeURIComponent(a.revision)+'/'+(a.approved?'revoke':'approve'));
    }}>
      {complete ? <p>{method.channel === 'MOMO' ? 'Mobile money' : 'Bank'} &middot; {method.provider} &middot; {method.accountName} &middot; {number}</p>
        : <p role="alert">Incomplete receiving details. Refresh before reviewing this account.</p>}
      {mayReview && <>
        <label><input type="checkbox" required/> {a.approved?'Withdraw approval for this account':'I verified these receiving details'}</label>
        <button disabled={busy} type="submit" style={{minHeight:48,marginInline:12}}>{a.approved?'Revoke approval':'Approve account'}</button>
      </>}
    </form>}
  </details>;
}
