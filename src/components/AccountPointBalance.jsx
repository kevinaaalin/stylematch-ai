import React, { useEffect, useState } from 'react';
import { subscriptionBalance } from '@/lib/subscriptionWalletClient';

export default function AccountPointBalance() {
  const [text,setText] = useState('讀取中…');
  useEffect(() => {
    let seq = 0;
    async function refresh() {
      const id = ++seq;
      try { const balance = await subscriptionBalance(); if (id === seq) setText(balance+' 點'); }
      catch { if (id === seq) setText('無法取得餘額'); }
    }
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); },15000);
    window.addEventListener('focus',refresh);
    window.addEventListener('stylematch:wallet-changed',refresh);
    return () => { ++seq; clearInterval(timer); window.removeEventListener('focus',refresh); window.removeEventListener('stylematch:wallet-changed',refresh); };
  },[]);
  return <span className="text-sm" data-account-balance>帳號錢包：{text}</span>;
}
