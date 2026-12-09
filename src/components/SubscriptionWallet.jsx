import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { subscriptionWalletRequest } from '@/lib/structuredSpaceApi';
import { quoteBusinessSubscription } from '@/lib/businessSubscriptionPolicy';


export default function SubscriptionWallet({ adminToken }) {
  const [wallets, setWallets] = useState([]);
  const [query,setQuery]=useState("");
  const request=(path,data={})=>subscriptionWalletRequest(path,{...data,admin_token:adminToken});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState('pro');
  const [cycle, setCycle] = useState('monthly');
  const [confirmed, setConfirmed] = useState(false);
  const [member, setMember] = useState('');
  const [receipt, setReceipt] = useState(() => crypto.randomUUID());
  const quote = quoteBusinessSubscription(plan, cycle);
  async function refresh() {
    const data = await request('/admin-list');
    setWallets(data.wallets);
  }
  useEffect(() => { refresh().catch(e => setError(e.message)); }, []);
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); await refresh(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="border-t border-stone-200 py-6">
    <div className="flex items-center justify-between"><h2 className="text-xl font-bold">訂閱點數帳本</h2><Button variant="ghost" size="icon" title="更新帳本" disabled={busy} onClick={() => run(refresh)}><RefreshCw className="h-4 w-4" /></Button></div>
    <p className="mt-2 text-sm text-amber-800">本機驗收：非真實付款。生圖使用帳號錢包，保留原瀏覽器點數。</p>
    <label>查詢會員 <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="帳號或團隊成員" /></label>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    <div className="mt-4 flex flex-wrap gap-3">
      <label>方案<select className="ml-2 rounded border p-2" value={plan} disabled={busy} onChange={e => { setPlan(e.target.value); setReceipt(crypto.randomUUID()); }}><option value="pro">Pro</option><option value="business">Team</option></select></label>
      <label>繳費週期<select className="ml-2 rounded border p-2" value={cycle} disabled={busy} onChange={e => { setCycle(e.target.value); setReceipt(crypto.randomUUID()); }}><option value="monthly">月繳</option><option value="annual">年繳</option></select></label>
    </div>
    <p className="mt-3">NT${quote.amount.toLocaleString()}；每月 {quote.pointsPerInstallment.toLocaleString()} 點，共 {quote.grantInstallments} 期</p>
    <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />我確認這是本機測試，不代表正式訂閱或已付款</label>
    <Button className="mt-3" disabled={busy || !confirmed} onClick={() => run(() => request('/local-activation', { plan_id: plan, cycle, payment_ref: receipt, confirm_local_test: true }))}>建立本機驗收訂閱</Button>
    {wallets.filter(w=>[w.owner,...w.members.map(m=>m.user)].some(id=>id.toLowerCase().includes(query.trim().toLowerCase()))).map(w => <div key={w.id} className="mt-6 border-t pt-4">
      <h3 className="font-semibold">{w.owner}：{w.balance.toLocaleString()} 點</h3>
      <p className="mt-2 text-sm">訂閱：{w.subscriptions[0]?.snapshot.terms.planId || '無'} · 到期：{w.subscriptions[0]?.ends_at?.slice(0,10) || '無'}</p>
      {<div className="mt-3 flex flex-wrap gap-2"><input aria-label="成員識別碼" className="min-w-0 rounded border p-2" value={member} onChange={e => setMember(e.target.value)} placeholder="本機測試成員識別碼" /><Button disabled={busy || !member.trim()} onClick={() => run(() => request(`/${w.id}/members`, { user_id: member.trim() }))}>加入成員</Button></div>}
      <ul className="mt-3 space-y-2">{w.members.map(m => <li key={m.user} className="flex flex-wrap items-center gap-3"><span className="break-all">{m.user} · {m.role}</span>{m.role !== 'owner' && <Button variant="outline" size="sm" disabled={busy} onClick={() => run(() => request(`/${w.id}/members`, { user_id: m.user, remove: true }))}>移除</Button>}</li>)}</ul>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>時間</th><th>點數</th><th>執行者</th></tr></thead><tbody>{w.ledger.map(row => <tr key={row.id} className="border-t"><td className="py-2">{new Date(row.created_at).toLocaleString('zh-TW')}</td><td>{row.points > 0 ? '+' : ''}{row.points}</td><td>{row.actor}</td></tr>)}</tbody></table></div>
    </div>)}
  </section>;
}
