// Scrub dashboard. Static, no build step, no external dependencies.
//
// Data source: ../deployments.json (written by the deployment side), with
// fallbacks to /deployments.json and ./deployments.json depending on how
// the site is served. If the file is absent or has no router contract, the
// dashboard shows an explicit "not deployed yet, unverified" state with the
// architecture and gate descriptions and no invented numbers, ids, or hashes.
//
// Optional deployments.json extensions understood here (ignored if absent):
//   "gates": { "zkProof": "real|unverified", "quorum": ..., "authorization": ..., "policy": ... }
// Without explicit gate data, gates stay Unverified even if txs are recorded;
// a recorded hash is shown as a link to check, not as proof a gate passed.
'use strict';

var GATES = [
  {
    key: 'zkProof',
    step: 'Gate 1',
    title: 'ZK reserves proof bound to the signed report',
    body: 'A BN254 Groth16 proof shows reserves cover liabilities without revealing the underlying positions. Its Poseidon commitment must match the attestor-signed report, so a proof for a different report is rejected.',
  },
  {
    key: 'quorum',
    step: 'Gate 2',
    title: '2-of-3 oracle quorum on valuation price',
    body: 'Reflector, RedStone and Chainlink are read on Stellar testnet. At least 2 of 3 fresh readings must agree with the attested valuation price within the deviation band. Oracles agree on a valuation price, not on fund NAV.',
  },
  {
    key: 'authorization',
    step: 'Gate 3',
    title: 'ML-DSA-65 attestor + treasurer authorization',
    body: 'A registered attestor signs the report (epoch, valuation price, commitment) and the treasurer signs this exact route (amount, destination domain, vault, nonce, expiry), both with post-quantum ML-DSA-65: 1952-byte public keys, 3309-byte signatures, verified by the Soroban host. A bad signature traps; it is not an error code.',
  },
  {
    key: 'policy',
    step: 'Gate 4',
    title: 'Policy / circuit breaker',
    body: 'The amount must be within the treasury policy cap, the attestation and route must be unexpired, and the router must not be paused. Even a proven, priced and signed route stops here if it breaks policy.',
  },
];

var FLOW = [
  ['1. Attest', 'Signed report + ZK reserves proof stored as an attestation with expiry.'],
  ['2. Authorize', 'Oracle quorum + treasurer signature + policy checks on the router.'],
  ['3. Burn', 'Circle CCTP burn on Stellar testnet (domain 27).'],
  ['4. Attest (Circle)', 'Circle attestation fetched for the burn message.'],
  ['5. Mint + deposit', 'Mint into the destination EVM vault on Base Sepolia (domain 6); shares credited. Yield from Aave v3 testnet supply.'],
];

// Each attack is a bad route; the third field names the gate that blocks it.
var ATTACKS = [
  ['Reserves below liabilities', 'E_BAD_PROOF (or proof generation failure)', 'Gate 1: ZK reserves proof'],
  ['Proof for a different report', 'E_COMMITMENT_MISMATCH', 'Gate 1: ZK proof bound to signed report'],
  ['Only one oracle agrees', 'E_QUORUM_FAILED', 'Gate 2: oracle quorum'],
  ['Stale oracle plus outlier oracle', 'E_STALE_ORACLE / E_QUORUM_FAILED', 'Gate 2: oracle quorum'],
  ['Flipped bit in treasurer signature', 'Host trap (ML-DSA-65 verify panics; NOT an error code)', 'Gate 3: ML-DSA-65 authorization'],
  ['Replayed route nonce', 'E_NONCE_USED', 'Gate 3: ML-DSA-65 authorization'],
  ['Expired route authorization', 'E_EXPIRED', 'Gate 3: ML-DSA-65 authorization'],
  ['Amount over policy cap', 'E_POLICY_LIMIT', 'Gate 4: policy / circuit breaker'],
  ['Route while router is paused', 'E_PAUSED', 'Gate 4: policy / circuit breaker'],
];

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function badge(kind, label) {
  return '<span class="badge badge-' + kind + '">' + esc(label) + '</span>';
}

function stellarContractLink(id) {
  return '<a href="https://stellar.expert/explorer/testnet/contract/' + encodeURIComponent(id) + '" target="_blank" rel="noopener">' + esc(id) + '</a>';
}
function stellarTxLink(hash) {
  return '<a href="https://stellar.expert/explorer/testnet/tx/' + encodeURIComponent(hash) + '" target="_blank" rel="noopener">' + esc(hash) + '</a>';
}
function baseTxLink(hash) {
  return '<a href="https://sepolia.basescan.org/tx/' + encodeURIComponent(hash) + '" target="_blank" rel="noopener">' + esc(hash) + '</a>';
}
function baseAddressLink(address) {
  return '<a href="https://sepolia.basescan.org/address/' + encodeURIComponent(address) + '" target="_blank" rel="noopener">' + esc(address) + '</a>';
}

function renderGates(deployments) {
  var gates = (deployments && deployments.gates) || {};
  document.getElementById('gate-grid').innerHTML = GATES.map(function (gate) {
    var status = gates[gate.key] || (gate.key === 'authorization' ? gates.routeAuth || gates.attestation : undefined);
    var statusBadge = status === 'real' ? badge('real', 'Real') : badge('unverified', 'Unverified');
    return (
      '<article class="gate-card">' +
      '<div class="gate-step">' + esc(gate.step) + '</div>' +
      '<h3>' + esc(gate.title) + '</h3>' +
      '<p>' + esc(gate.body) + '</p>' +
      statusBadge +
      '</article>'
    );
  }).join('');
}

function renderFlow() {
  document.getElementById('flow-list').innerHTML = FLOW.map(function (step) {
    return '<li><strong>' + esc(step[0]) + '</strong>' + esc(step[1]) + '</li>';
  }).join('');
}

function kvRow(label, valueHtml, badgeHtml) {
  return '<div class="kv"><span class="k">' + esc(label) + '</span><span class="v">' + valueHtml + '</span>' + (badgeHtml || '') + '</div>';
}

function renderContracts(deployments) {
  var panel = document.getElementById('contracts-panel');
  var contracts = (deployments && deployments.contracts) || {};
  var rows = [];
  var known = [
    ['router', 'Router (Soroban)'],
    ['attestorRegistry', 'Attestor registry (Soroban)'],
    ['quorum', 'Oracle quorum (Soroban)'],
    ['mockRails', 'Mock rails: Axelar / LayerZero adapters (Soroban)'],
  ];
  known.forEach(function (entry) {
    var id = contracts[entry[0]];
    if (id) {
      var b = entry[0] === 'mockRails' ? badge('mocked', 'MOCKED') : badge('real', 'Real');
      rows.push(kvRow(entry[1], stellarContractLink(id), b));
    } else {
      rows.push(kvRow(entry[1], 'not deployed yet', badge('unverified', 'Unverified')));
    }
  });
  if (deployments && deployments.evmVault) {
    rows.push(kvRow('Destination vault (Base Sepolia EVM)', baseAddressLink(deployments.evmVault), badge('real', 'Real')));
  } else {
    rows.push(kvRow('Destination vault (Base Sepolia EVM)', 'not deployed yet', badge('unverified', 'Unverified')));
  }
  panel.innerHTML = rows.join('');
}

function renderRoutes(deployments) {
  var panel = document.getElementById('routes-panel');
  var txs = (deployments && deployments.txs) || {};
  var rows = [];
  if (txs.attest) rows.push(kvRow('Attestation tx (Stellar)', stellarTxLink(txs.attest), badge('real', 'Real')));
  if (txs.route) rows.push(kvRow('Route tx (Stellar)', stellarTxLink(txs.route), badge('real', 'Real')));
  if (txs.cctpBurn) rows.push(kvRow('CCTP burn tx (Stellar, domain 27)', stellarTxLink(txs.cctpBurn), badge('real', 'Real')));
  if (txs.cctpMint) rows.push(kvRow('CCTP mint tx (Base Sepolia, domain 6)', baseTxLink(txs.cctpMint), badge('real', 'Real')));
  if (rows.length === 0) {
    panel.innerHTML =
      '<p class="empty">No routes recorded yet. ' +
      'When a route settles, its attestation, route, CCTP burn and CCTP mint transaction hashes will appear here ' +
      'from deployments.json, each linked to its explorer. Until then this section stays empty on purpose: ' +
      'no placeholder hashes, no sample amounts.</p>';
    return;
  }
  panel.innerHTML = rows.join('');
}

function renderAttacks(deployments) {
  var panel = document.getElementById('attacks-panel');
  var recorded = (deployments && Array.isArray(deployments.attacks)) ? deployments.attacks : [];
  var byName = {};
  recorded.forEach(function (a) {
    if (a && a.name) byName[String(a.name).toLowerCase()] = a;
  });
  var rows = ATTACKS.map(function (attack, i) {
    var match = byName[attack[0].toLowerCase()];
    var result;
    if (match && match.result === 'pass') result = badge('real', 'Pass (recorded)');
    else if (match && match.result === 'fail') result = badge('fail', 'Fail (recorded)');
    else result = badge('unverified', 'Unverified');
    var detail = match && match.detail ? esc(match.detail) : 'Not run yet, or no result recorded in deployments.json.';
    return (
      '<tr><td>' + (i + 1) + '</td><td>' + esc(attack[0]) + '</td><td>' + esc(attack[2]) + '</td>' +
      '<td class="expected">' + esc(attack[1]) + '</td>' +
      '<td>' + result + '</td><td>' + detail + '</td></tr>'
    );
  }).join('');
  panel.innerHTML =
    '<table><thead><tr><th>#</th><th>Bad route</th><th>Blocked by</th><th>Expected outcome</th><th>Result</th><th>Detail</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table>';
}

function renderBanner(deployments, source) {
  var banner = document.getElementById('status-banner');
  var router = deployments && deployments.contracts && deployments.contracts.router;
  if (router) {
    banner.className = 'status-banner is-deployed';
    banner.innerHTML =
      '<strong>Deployment recorded.</strong>' +
      '<span>Router ' + esc(router) + ' on ' + esc(deployments.network || 'testnet') +
      ', loaded from ' + esc(source) + '. Open the explorer links below, or run ' +
      '<code>scrub verify</code> to re-check against public testnet data. ' +
      'Axelar and LayerZero messages sent on testnet; vault yield from Aave v3 testnet supply.</span>';
    var cctpBadge = document.querySelector('[data-rail-badge="cctp"]');
    if (deployments.txs && deployments.txs.cctpBurn && deployments.txs.cctpMint) {
      cctpBadge.className = 'badge badge-real';
      cctpBadge.textContent = 'Real';
    }
  } else {
    banner.className = 'status-banner is-unverified';
    banner.innerHTML =
      '<strong>Not deployed yet, unverified.</strong>' +
      '<span>No deployments.json with a router contract was found, so every gate, contract and route below is ' +
      'Unverified and no numbers are shown. The architecture and gate descriptions are real design; ' +
      'the on-chain evidence does not exist yet. Axelar and LayerZero messages sent on testnet; vault yield from Aave v3 testnet supply.</span>';
  }
}

function render(deployments, source) {
  renderBanner(deployments, source);
  renderGates(deployments);
  renderFlow();
  renderContracts(deployments);
  renderRoutes(deployments);
  renderAttacks(deployments);
}

function tryFetch(url) {
  return fetch(url, { cache: 'no-store' }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

function loadDeployments() {
  var candidates = ['../deployments.json', '/deployments.json', './deployments.json'];
  var attempt = function (index) {
    if (index >= candidates.length) {
      render(null, null);
      return;
    }
    tryFetch(candidates[index])
      .then(function (data) {
        render(data, candidates[index]);
      })
      .catch(function () {
        attempt(index + 1);
      });
  };
  attempt(0);
}

document.addEventListener('DOMContentLoaded', loadDeployments);
