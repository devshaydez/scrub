'use strict';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sx=h=>'https://stellar.expert/explorer/testnet/tx/'+h;
const bx=h=>'https://sepolia.basescan.org/tx/'+h;
const ba=h=>'https://sepolia.basescan.org/address/'+h;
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
 const dup=(d.evidenceMatrix.rows||[]).find(r=>r.name==='duplicate attestor signer');
 const attacks=dup?[...d.attacks,{name:dup.name,gate:'attestor threshold (DuplicateSigner #21)',result:dup.result}]:d.attacks;
 document.getElementById('attacknote').textContent=`${attacks.length} bad routes, each blocked by a named gate (${d.attacks.length} run by make attack, plus duplicate attestor signer from the evidence matrix).`;
 document.getElementById('attacks').innerHTML=attacks.map(a=>`<tr><td>${esc(a.name)}</td><td>${esc(a.gate)}</td><td><span class="badge">${esc(a.result)}</span></td></tr>`).join('');
const sf=h.stateFinal||{};
 document.getElementById('vault').innerHTML=`<p>Vault <a href="${ba(h.vault)}" target="_blank" rel="noopener">${esc(h.vault)}</a> · read back ${esc(sf.readAtUtc||'unavailable')} at Base Sepolia block ${esc(sf.block??'unavailable')}: totalAssets ${esc(sf.totalAssets??'unavailable')}, totalShares ${esc(sf.totalShares??'unavailable')}, aToken balance ${esc(sf.aTokenBalance??'unavailable')}, liquid USDC ${esc(sf.liquidUsdc??'unavailable')} (USDC base units, from deployments.json).</p>`;

 const life=[['Requested','route parameters fixed in the signed authorization'],['Signed','attest tx '+h.attestTx],['Burned','burn tx '+h.burnTx],['CCTP pending','Circle Iris status: '+(h.irisStatus||'unavailable')],['Minted','mint tx '+h.mintTx],['Credited','credit tx '+h.creditTx],['Supplied','supply tx '+h.supplyTx]];
 document.getElementById('lifecycle').innerHTML=life.map(x=>`<li><strong>${esc(x[0])}</strong> — ${esc(x[1])} <span class="badge">done</span></li>`).join('');
 document.getElementById('iris').textContent='Resume rule: re-check Iris by burn tx; never re-burn. Mint recipient is the allowlisted vault, bound in the signed route.';
 const burned=Number(h.amountBurnedUsdc), minted=Number(h.mintedUsdc6dec)/1e6, fee=burned-minted;
 document.getElementById('fees').innerHTML=`<table><tbody>
 <tr><td>Burned on Stellar</td><td>${burned.toFixed(2)} USDC</td></tr>
 <tr><td>CCTP fee (burned minus minted, from deployments.json)</td><td>${fee.toFixed(2)} USDC</td></tr>
 <tr><td>Minted into vault</td><td>${minted.toFixed(2)} USDC</td></tr>
 <tr><td>Gas payer for mint</td><td>${esc(h.mintGasPayer||'unavailable')} (from deployments.json)</td></tr>
 <tr><td>Vault liquid USDC (final read-back)</td><td>${esc(sf.liquidUsdc)} base units</td></tr>
 <tr><td>Supplied to Aave (aToken balance)</td><td>${esc(sf.aTokenBalance)} base units at ${esc(sf.supplyAprPct)}% APR recorded</td></tr>
 <tr><td>Withdrawal</td><td>Groth16 ownership proof + nullifier; position commitment hides owner, amounts public. No cooldown is recorded in deployments.json.</td></tr>
 </tbody></table>`;
 const rows=[['Router (Stellar testnet)',d.contracts.router],['Quorum (Stellar testnet)',d.contracts.quorum],['Attestor registry (Stellar testnet)',d.contracts.attestorRegistry],['Axelar adapter (Stellar testnet)',d.contracts.axelarAdapter],['Vault (Base Sepolia)',h.vault]];
 document.getElementById('contracts').innerHTML=rows.map(r=>`<tr><td>${esc(r[0])}</td><td><code>${esc(r[1])}</code></td></tr>`).join('');
fetch('../errors.json').then(r=>r.json()).then(j=>{document.getElementById('errors').innerHTML=j.errors.map(e=>`<tr><td><details><summary>${esc(e.message)}</summary>Technical detail: #${e.code} ${esc(e.name)}</details></td><td>${esc(e.message)}</td><td>${esc(e.nextAction)}</td></tr>`).join('')}).catch(()=>{document.getElementById('errors').innerHTML='<tr><td colspan="3">unavailable</td></tr>'});

 document.getElementById('c-vault').value=h.vault;
 document.getElementById('c-nonce').value=(h.nonce??0)+1;
 document.getElementById('c-expiry').value=Math.floor(Date.now()/1000)+3600;
 const receipt=()=>({role:document.getElementById('role').value,org:document.getElementById('org').value||'unlabeled',amount:document.getElementById('c-amount').value,destination:'base-sepolia',vault:document.getElementById('c-vault').value,nonce:Number(document.getElementById('c-nonce').value),expiry:Number(document.getElementById('c-expiry').value),attestationId:h.attestationId,remainingCap:'unavailable (read on-chain before signing)',oracleAge:'unavailable (check freshness before signing)',gateResults:'preflight: node ops/preflight.mjs'});
 document.getElementById('receipt').onclick=()=>{document.getElementById('receipt-out').textContent=JSON.stringify(receipt(),null,2)};
 document.getElementById('sign').onclick=async()=>{const r=receipt();if(r.role==='auditor'){document.getElementById('receipt-out').textContent='Auditor role is read-only.';return}
  try{const resp=await fetch('http://127.0.0.1:8787/sign-route',{method:'POST',headers:{'content-type':'application/json','x-scrub-role':r.role},body:JSON.stringify(r)});document.getElementById('receipt-out').textContent=JSON.stringify(await resp.json(),null,2)}
  catch(e){document.getElementById('receipt-out').textContent='Signer service unavailable: run SCRUB_TREASURER_KEY=<keyfile> node ops/signer-service.mjs on your machine. No key was entered in the browser.'}};
 document.getElementById('g-sim').onclick=()=>{const cap=document.getElementById('g-cap').value,th=Number(document.getElementById('g-threshold').value);
  const problems=[];if(cap&&!(Number(cap)>0))problems.push('cap must be positive');if(th<2)problems.push('threshold below 2 removes threshold protection');
  document.getElementById('g-out').textContent=JSON.stringify({diff:[{field:'capUsdc',to:cap||null},{field:'threshold',to:th}],problems,requires:'two-person approval, admin transaction, on-chain verify read-back'},null,2)};
 document.getElementById('w-check').onclick=()=>{document.getElementById('w-out').textContent=JSON.stringify({migrationWithdrawTx:d.yield?.migration?.withdrawTx||'unavailable',method:d.yield?.migration?.method||'unavailable'},null,2)};
 const packet=()=>({routeId:'0x'+h.routeId,steps:{attest:h.attestTx,burn:h.burnTx,mint:h.mintTx,credit:h.creditTx,supply:h.supplyTx},verifierCommand:'node cli/bin/scrub.js verify',limits:'Testnet only. No audit claimed.'});
 const dl=(name,text,type)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click()};
 document.getElementById('dl-json').onclick=()=>dl('scrub-audit-packet.json',JSON.stringify(packet(),null,2),'application/json');
 document.getElementById('dl-csv').onclick=()=>dl('scrub-audit-packet.csv','field,value\n'+Object.entries(packet().steps).map(([k,v])=>`step.${k},${v}`).join('\n'),'text/csv');
 document.getElementById('statuspage').innerHTML=`<p>Recorded status: headline route supplied, Iris ${esc(h.irisStatus||'unavailable')}, vault totalAssets ${esc(sf.totalAssets??'unavailable')} at Base block ${esc(sf.block??'unavailable')}. Live checks: <code>node ops/alerts.mjs</code>. Incident history: none recorded in deployments.json.</p>`;
}).catch(e=>{document.getElementById('status').textContent='Could not load deployments.json: '+e.message});
