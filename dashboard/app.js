'use strict';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sx=h=>'https://stellar.expert/explorer/testnet/tx/'+h;
const bx=h=>'https://sepolia.basescan.org/tx/'+h;
async function load(){for(const p of['../deployments.json','./deployments.json','/deployments.json']){try{const r=await fetch(p);if(r.ok)return r.json()}catch(e){}}throw new Error('deployments.json not found')}
load().then(d=>{
 const h=d.headlineRoute,g=d.gates;
 document.getElementById('status').textContent=`Live testnet evidence · router ${d.contracts.router} · vault ${h.vault}`;
 const gates=[
  ['1. ZK reserves proof','Groth16 proof reserves cover liabilities, bound by Poseidon commitment to the signed report.',g.zkReservesProof],
  ['2. Peg gate + oracle quorum','Primary: USDC/USD peg gate on the asset moving. Plus BTC/USD NAV valuation quorum (Reflector, RedStone, Chainlink).',g.usdcPegGate],
  ['3. ML-DSA-65 authorization','2-of-3 attestors sign the report; treasurer signs the exact route. Post-quantum signatures, verified by the Soroban host.',g.mlDsaAuthorization],
  ['4. Policy / circuit breaker','Cap, allowlists, expiry, nonce replay protection and pause switch. Any failure, no burn.',g.policyCircuitBreaker]];
 document.getElementById('gates').innerHTML=gates.map(x=>`<article><h3>${esc(x[0])}</h3><p>${esc(x[1])}</p><span class="badge">${esc(String(x[2]).startsWith('real')?'Real':'Check deployments.json')}</span></article>`).join('');
 document.getElementById('routeid').innerHTML=`Route ID <code>0x${esc(h.routeId)}</code> — same ID for burn, mint, credit and supply.`;
 const steps=[
  ['Attest','2-of-3 ML-DSA-65 signatures + Groth16 reserves proof verified on Stellar',sx(h.attestTx),h.attestTx],
  ['Burn',`${h.amountBurnedUsdc} USDC burned on Stellar via Circle CCTP after every gate passed`,sx(h.burnTx),h.burnTx],
  ['Mint',`${(Number(h.mintedUsdc6dec)/1e6).toFixed(2)} USDC minted by Circle directly into the vault`,bx(h.mintTx),h.mintTx],
  ['Credit',`Credited under the same route ID: principal ${h.position.principal}, shares ${h.position.shares}`,bx(h.creditTx),h.creditTx],
  ['Supply','Supplied to Aave v3 on Base Sepolia; interest accrues (see README read-back)',bx(h.supplyTx),h.supplyTx]];
 document.getElementById('steps').innerHTML=steps.map(s=>`<li><strong>${esc(s[0])}</strong> — ${esc(s[1])}<br><a href="${s[2]}" target="_blank" rel="noopener">${esc(s[3])}</a></li>`).join('');
 document.getElementById('attacknote').textContent=`${d.attacks.length} bad routes, each blocked by a named gate.`;
 document.getElementById('attacks').innerHTML=d.attacks.map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.gate)}</td><td><span class="badge">${esc(a.result)}</span></td></tr>`).join('');
}).catch(e=>{document.getElementById('status').textContent='Could not load deployments.json: '+e.message});
