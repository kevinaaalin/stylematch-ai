import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { subscriptionWalletRequest } from '@/lib/structuredSpaceApi';

export default function AdminWalletCredit({adminToken}) {
  const [owner,setOwner] = useState('stylematch-local-user');
  const [points,setPoints] = useState('1000');
  const [reason,setReason] = useState('生圖功能測試');
  const [key,setKey] = useState(() => crypto.randomUUID());
  const [receipt,setReceipt] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  if (!['127.0.0.1','localhost','[::1]'].includes(location.hostname)) return null;
  return <section className="mt-5 border-t py-5">
    <h2 className="text-xl font-bold">管理員測試加點</h2>
    <form className="mt-3 grid max-w-xl gap-3" onSubmit={async e => {
      e.preventDefault(); if (busy || receipt) return;
      setBusy(true); setError('');
      try { setReceipt(await subscriptionWalletRequest('/admin-credit',{owner:owner.trim(),points:Number(points),reason:reason.trim(),request_id:key,admin_token:adminToken})); }
      catch (failure) { setError(failure.message); } finally { setBusy(false); }
    }}>
      <fieldset disabled={busy || Boolean(receipt)} className="grid gap-3 sm:grid-cols-2">
        <label>錢包擁有者<input className="block w-full rounded border p-2" required value={owner} onChange={e=>setOwner(e.target.value)} /></label>
        <label>增加點數<input className="block w-full rounded border p-2" required type="number" min="1" max="10000" value={points} onChange={e=>setPoints(e.target.value)} /></label>
        <label>加點原因<input className="block w-full rounded border p-2" required maxLength={200} value={reason} onChange={e=>setReason(e.target.value)} /></label>
      </fieldset>
      {!receipt && <Button disabled={busy}>確認增加測試點數</Button>}
      {error && <p role="alert">{error}</p>}
    </form>
    {receipt && <div className="mt-3 space-y-2"><p role="status">{receipt.owner} 已入帳 {receipt.points} 點，餘額 {receipt.balance} 點。</p>
      <Button variant="ghost" onClick={()=>{setReceipt(null);setKey(crypto.randomUUID());}}>新增另一筆</Button></div>}
  </section>;
}
