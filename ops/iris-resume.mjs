// Route resume check: query Circle Iris attestation status for a burn tx.
// Never re-burn; resume means checking Iris, then mint/credit/supply state.
export async function irisStatus(burnTx, fetchFn = fetch) {
  const url = `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burnTx}`;
  const r = await fetchFn(url);
  if (!r.ok) return { status: 'unavailable', httpStatus: r.status, url };
  const j = await r.json();
  return { status: j.messages?.[0]?.status ?? 'unavailable', url };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync } = await import('node:fs');
  const d = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
  console.log(JSON.stringify(await irisStatus(process.argv[2] || d.headlineRoute.burnTx), null, 2));
}
