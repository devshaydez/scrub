// Local signer service (testnet). Keys stay on this machine: loaded from
// SCRUB_TREASURER_KEY / SCRUB_ATTESTOR_KEY file paths in env, never sent to
// or stored in the browser. Browser console POSTs a pre-sign receipt; the
// service returns an ML-DSA-65 signature over the canonical route message.
// Roles: treasurer signs routes, attestor signs reports, auditor is read-only
// (no signing endpoint). Key rotation: generate a new keypair with
// `scrub keygen`, register the new public key on-chain (admin), retire the
// old attestor ID, then point the env var at the new file. See
// docs/PRODUCTION_ROADMAP.md.
import { createServer } from 'node:http';
import { readKeypairFile, signMessage, verifyMessage } from '../cli/src/keys.js';
import { buildRouteMessage, parseScaled1e7 } from '../cli/src/messages.js';

export function receiptFor({ router, amount, vault, nonce, expiry, attestationId }) {
  return { router, amount, destination: 'base-sepolia', vault, nonce, expiry, attestationId,
    warning: 'Check amount, vault, nonce and expiry before signing. Testnet only.' };
}
export function signRouteReceipt(receipt, keypair) {
  const msg = buildRouteMessage({ router: receipt.router, amountScaled: parseScaled1e7(receipt.amount),
    destDomain: 6, vault: receipt.vault, nonce: receipt.nonce,
    expiry: receipt.expiry, attestationId: receipt.attestationId });
  const sig = signMessage(msg, keypair.secretKey);
  return { receipt, signatureHex: Buffer.from(sig).toString('hex'),
    verified: verifyMessage(sig, msg, keypair.publicKey) };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.SCRUB_SIGNER_PORT || 8787);
  createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method !== 'POST' || req.url !== '/sign-route') { res.statusCode = 404; return res.end('{"error":"not found"}'); }
    const role = req.headers['x-scrub-role'];
    if (role !== 'treasurer') { res.statusCode = 403; return res.end('{"error":"only treasurer role may sign"}'); }
    const path = process.env.SCRUB_TREASURER_KEY;
    if (!path) { res.statusCode = 503; return res.end('{"error":"SCRUB_TREASURER_KEY not set on signer host"}'); }
    let body = ''; for await (const c of req) body += c;
    try { res.end(JSON.stringify(signRouteReceipt(receiptFor(JSON.parse(body)), readKeypairFile(path)))); }
    catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: String(e.message || e) })); }
  }).listen(port, '127.0.0.1', () => console.log(`signer service on 127.0.0.1:${port} (testnet, keys stay local)`));
}
