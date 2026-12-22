import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { AddrLine, Badge, EmptyState, ErrorState, ExtLink, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { headline } from '../lib/derive.js';
import { hasValue } from '../lib/format.js';

function ContractsBody() {
  const { loading, errorDetail, retry, data } = useData();
  if (loading) return <div className="table-wrap contract-table-wrap"><p className="loading">Loading contracts…</p></div>;
  if (errorDetail) return <div className="table-wrap contract-table-wrap"><ErrorState detail={errorDetail} onRetry={retry} /></div>;
  if (!data) return null;

  const c = data.contracts || {};
  const y = data.yield || {};
  const h = headline(data);
  const rows = [
    ['Router', 'Stellar testnet', 'Checks the four gates, then burns USDC through Circle CCTP.', c.router, 'stellar', ''],
    ['Quorum', 'Stellar testnet', 'Reads the price feeds and checks that they agree.', c.quorum, 'stellar', ''],
    ['Attestor registry', 'Stellar testnet', 'Lists the approved attestors.', c.attestorRegistry, 'stellar', ''],
    ['Axelar adapter', 'Stellar testnet', 'Sends the route-ID audit message over Axelar.', c.axelarAdapter, 'stellar', ''],
    ['LayerZero adapter', 'Stellar testnet', 'Sends the route-ID audit message over LayerZero.', c.layerzeroAdapter, 'stellar', ''],
    ['Vault (ScrubVaultV2)', 'Base Sepolia', 'Holds minted USDC, credits positions and supplies to Aave v3.', y.vaultV2 || data.evmVaultV2 || h.vault, 'base', 'Headline vault'],
    ['Axelar receiver', 'Base Sepolia', 'Receives Axelar audit messages.', c.axelarReceiverBaseSepolia, 'base', ''],
    ['LayerZero receiver', 'Arbitrum Sepolia', 'Receives LayerZero audit messages.', c.layerzeroReceiverArbSepolia, 'arbitrum', ''],
    ['Test peg reader', 'Stellar testnet', 'Test-only price reader used to try a USDC depeg in the attack lab; not for real routes.', c.testPegReader, 'stellar', 'Test only'],
  ].filter((r) => hasValue(r[3]));

  const o = data.oracles || {};
  const ax = data.axelar || {};
  const lz = data.layerzero || {};
  const tp = data.testPegReader || {};
  const moreRows = [
    ['Aave v3 pool (Base Sepolia)', y.pool, 'base'],
    ['Aave aToken (aBasSepUSDC)', y.aToken, 'base'],
    ['USDC asset (Circle CCTP token)', y.asset, 'base'],
    ['Position verifier', y.positionVerifier, 'base'],
    ['Aave pool addresses provider', y.poolAddressesProvider, 'base'],
    ['Matrix vault (destructive tests)', data.matrixVault?.address, 'base'],
    ['Reflector oracle reader (Stellar)', o.reflector, 'stellar'],
    ['RedStone oracle reader (Stellar)', o.redstone, 'stellar'],
    ['Chainlink BTC/USD proxy (Stellar)', o.chainlinkProxy, 'stellar'],
    ['Test quorum for the depeg row (test only)', tp.testQuorum, 'stellar'],
    ['Test router for the depeg row (test only)', tp.testRouter, 'stellar'],
    ['Axelar gateway (Stellar)', ax.gateway, 'stellar'],
    ['Axelar gas service (Stellar)', ax.gasService, 'stellar'],
    ['LayerZero endpoint (Stellar)', lz.endpoint, 'stellar'],
  ].filter((r) => hasValue(r[1]));

  return (
    <>
      <div className="table-wrap contract-table-wrap">
        <table className="data-table contract-table" aria-label="Current contracts">
          <thead>
            <tr>
              <th scope="col">Contract</th>
              <th scope="col">Chain</th>
              <th scope="col">What it does</th>
              <th scope="col">Address</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length ? (
              <tr><td colSpan="4" className="state state--empty"><span className="state__title">Empty</span> No contracts are recorded in deployments.json yet.</td></tr>
            ) : rows.map(([name, chain, does, addr, chainKey, flag]) => (
              <tr key={name}>
                <td data-label="Contract">
                  <span className="contract-name">{name}</span>
                  {flag ? <Badge kind={flag === 'Test only' ? 'warn' : 'neutral'}>{flag}</Badge> : null}
                </td>
                <td data-label="Chain">
                  <span className="chain-chip">
                    <span className={`chain-dot chain-dot--${chainKey === 'arbitrum' ? 'arb' : chainKey}`}></span>{chain}
                  </span>
                </td>
                <td data-label="What it does"><span className="contract-does">{does}</span></td>
                <td data-label="Address"><AddrLine addr={addr} chain={chainKey} label={name + ' address'} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="table-note">The test matrix vault is a separate test deployment, used for destructive tests. Addresses are shown in full here, each with a copy action and an explorer link.</p>

      <Tech summary="More addresses: test reader, receivers and Aave" className="tech--block" id="more-addresses">
        {moreRows.length ? (
          <ul className="addr-list">
            {moreRows.map(([name, addr, chain]) => (
              <li key={name}>
                <span className="addr-list__name">{name}</span>
                <AddrLine addr={addr} chain={chain} label={name + ' address'} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="state state--empty"><span className="state__title">Empty</span> No supporting addresses are recorded in deployments.json.</p>
        )}
      </Tech>

      <div className="source-row" aria-label="Source files">
        <ExtLink href="https://github.com/devshaydez/scrub">Source repository</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/STATUS.md">STATUS.md</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/README.md">README.md</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/ARCHITECTURE.md">ARCHITECTURE.md</ExtLink>
        <ExtLink href="https://github.com/devshaydez/scrub/blob/main/docs/DETAILS.md">docs/DETAILS.md</ExtLink>
        <a className="textlink" href="../errors.json" target="_blank" rel="noopener">errors.json</a>
        <a className="textlink" href="../deployments.json" target="_blank" rel="noopener">deployments.json</a>
      </div>
    </>
  );
}

export function ContractsScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Contracts and evidence</p>
        <h1 id="contracts-title">Every address, hash and source file.</h1>
        <p className="section__lead">Current deployment only. Technical names live here; everywhere else they sit inside technical detail expanders.</p>
      </header>
      <ContractsBody />
    </ScreenFrame>
  );
}
