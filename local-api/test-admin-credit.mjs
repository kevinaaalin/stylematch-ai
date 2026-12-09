import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { createSubscriptionWallet } from './subscription-wallet.mjs';

const ctx = {tenant_id:'test',user_id:'member'};
const db = new DatabaseSync(':memory:');
const ledger = createSubscriptionWallet(db,{allowLocalTest:true});
const request = {owner:'member',points:1000,reason:'QA',request_id:randomUUID()};
const receipt = ledger.creditTestPoints(request,ctx);
assert.equal(receipt.balance,1000);
assert.equal(ledger.creditTestPoints(request,ctx).reused,true);
assert.throws(()=>ledger.creditTestPoints({...request,owner:'other'},ctx));
assert.throws(()=>ledger.creditTestPoints({...request,points:-1},ctx));
ledger.debit(receipt.wallet,{kind:'image',outputId:'qa-output'},ctx);
assert.equal(ledger.status(receipt.wallet,ctx).balance,990);
assert.equal(ledger.status(receipt.wallet,ctx).ledger.length,2);
db.close();
