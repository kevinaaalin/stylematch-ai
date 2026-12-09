import React,{useState} from 'react';
import {Button} from '@/components/ui/button';
import SubscriptionWallet from '@/components/SubscriptionWallet';
import AdminWalletCredit from '@/components/AdminWalletCredit';
import {subscriptionWalletRequest} from '@/lib/structuredSpaceApi';

export default function MemberAdmin(){
  const [input,setInput]=useState(''),[token,setToken]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function unlock(e){
    e.preventDefault();setBusy(true);setError('');
    try{await subscriptionWalletRequest('/admin-list',{admin_token:input});setToken(input);setInput('');}
    catch(err){setError(err.message);}finally{setBusy(false);}
  }
  return <main className="mx-auto max-w-5xl space-y-6 px-5 py-10"><h1 className="text-2xl font-bold">管理後台</h1>
    {token?<><Button variant="outline" onClick={()=>setToken('')}>離開管理模式</Button><SubscriptionWallet adminToken={token}/><AdminWalletCredit adminToken={token}/></>:
    <form onSubmit={unlock} className="flex flex-wrap items-center gap-3"><label>管理員金鑰 <input type="password" className="rounded border p-2" required value={input} onChange={e=>setInput(e.target.value)}/></label><Button disabled={busy}>登入管理後台</Button></form>}
    {error&&<p role="alert">{error}</p>}</main>;
}
