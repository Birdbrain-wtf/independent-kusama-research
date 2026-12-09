// Re-reads the live figures behind the dated data files and flags any that moved more than 10%.
// Usage: node refresh-check.mjs   (read-only, writes nothing)
import { ApiPromise, WsProvider } from '@polkadot/api';
import { readFileSync } from 'node:fs';

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const treasury = load('treasury-and-income-2026-12-09.json');
const fellowship = load('fellowship-2026-12-09.json');

const connect = (url) => ApiPromise.create({ provider: new WsProvider(url), noInitWarn: true });
const rows = [];
const check = (what, before, now, file) => {
  const change = before ? (now - before) / before : 0;
  rows.push({ what, before, now, change, file, flag: Math.abs(change) > 0.1 });
};

const ah = await connect('wss://kusama-asset-hub-rpc.polkadot.io');
const acct = await ah.query.system.account(treasury.treasury.account);
check('Kusama treasury, KSM', treasury.treasury.free_ksm, Number(acct.data.free.toBigInt()) / 1e12, 'treasury-and-income');
for (const id of [20, 25]) {
  const b = await ah.query.bounties.bounties(id);
  const j = b.toJSON();
  if (!j) { rows.push({ what: `Bounty #${id}`, note: 'not found, may be closed', flag: true }); continue; }
  rows.push({ what: `Bounty #${id} status`, now: Object.keys(j.status)[0], before: 'active', file: 'collators-and-rpc', flag: Object.keys(j.status)[0] !== 'active' });
}
await ah.disconnect();

const col = await connect('wss://polkadot-collectives-rpc.polkadot.io');
const st = (await col.query.fellowshipSalary.status()).toJSON();
const paid = (Number(BigInt(st.totalRegistrations)) + Number(BigInt(st.totalUnregisteredPaid))) / 1e18;
rows.push({ what: `Fellowship cycle ${st.cycleIndex} paid so far, US$`, now: Math.round(paid), before: 'cycle 33: 66,250', file: 'fellowship' });
check('Fellowship budget a cycle, US$', fellowship.salary_parameters.budget_per_cycle, Number(BigInt(st.budget)) / 1e18, 'fellowship');
await col.disconnect();

const pah = await connect('wss://polkadot-asset-hub-rpc.polkadot.io');
const hollar = await pah.query.foreignAssets.account({ parents: 1, interior: { X2: [{ Parachain: 2034 }, { GeneralIndex: 222 }] } }, fellowship.funding.salary_account.split(' ')[0]);
const h = hollar.toJSON();
check('Fellowship salary account, HOLLAR', fellowship.funding['balance_on_2026-12-09'].HOLLAR, h ? Number(BigInt(h.balance)) / 1e18 : 0, 'fellowship');
await pah.disconnect();

for (const r of rows) {
  const pct = r.change !== undefined ? ` (${(r.change * 100).toFixed(1)}%)` : '';
  console.log(`${r.flag ? 'MOVED ' : '      '}${r.what}: ${r.before} -> ${r.now ?? r.note}${pct}${r.file ? `  [data/${r.file}*.json]` : ''}`);
}
console.log(rows.some((r) => r.flag) ? '\nSome figures moved. Re-read them and date a new data file.' : '\nNothing moved more than 10%.');
