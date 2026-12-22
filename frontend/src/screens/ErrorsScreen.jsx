import { ScreenFrame } from '../components/ScreenFrame.jsx';
import { EmptyState, ErrorState, ExtLink, Loading, Tech } from '../components/ui.jsx';
import { useData } from '../lib/context.jsx';
import { orUnavailable } from '../lib/format.js';

function ErrorsBody() {
  const { loading, errorDetail, retry, errors, errorsError, errorsNote } = useData();
  if (loading) return <div className="table-wrap table-scroll"><p className="loading">Loading error registry…</p></div>;
  if (errorDetail) return <div className="table-wrap table-scroll"><ErrorState detail={errorDetail} onRetry={retry} /></div>;

  return (
    <>
      <div className="table-wrap table-scroll" tabIndex="0" role="region" aria-label="Plain-English error registry">
        <table className="data-table" aria-label="Contract errors and next actions">
          <thead>
            <tr>
              <th scope="col">What it means</th>
              <th scope="col">Next action</th>
              <th scope="col">Technical detail</th>
            </tr>
          </thead>
          <tbody>
            {errorsError ? (
              <tr>
                <td colSpan="3" className="state state--error" role="alert">
                  <span className="state__title">Unavailable</span> The error registry could not be loaded from errors.json. {errorsError}{' '}
                  <button className="textlink state__retry" type="button" onClick={retry}>Try again</button>
                </td>
              </tr>
            ) : !errors.length ? (
              <tr><td colSpan="3" className="state state--empty"><span className="state__title">Empty</span> No error registry entries were loaded from errors.json.</td></tr>
            ) : errors.map((e) => (
              <tr key={`${e.code}-${e.name}`}>
                <td data-label="What it means"><span className="rowtitle">{orUnavailable(e.message)}</span></td>
                <td data-label="Next action">{orUnavailable(e.nextAction)}</td>
                <td data-label="Technical detail">
                  <Tech summary="Technical detail"><p><code>#{orUnavailable(e.code)} {orUnavailable(e.name)}</code></p></Tech>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="table-note">{errorsNote || 'Bad signatures trap in the host (CAP-87) and have no code.'}</p>
    </>
  );
}

export function ErrorsScreen({ screen, onOpenIndex }) {
  return (
    <ScreenFrame screen={screen} onOpenIndex={onOpenIndex}>
      <header className="section__head">
        <p className="eyebrow">Plain-English error registry</p>
        <h1 id="errors-title">What a blocked route means.</h1>
        <p className="section__lead">Every contract error from the single source in <code>errors.json</code>, with what it means and the next action. Raw codes and names stay behind technical detail.</p>
      </header>
      <ErrorsBody />
      <div className="source-row" aria-label="Error registry source">
        <ExtLink href="../errors.json">Open errors.json</ExtLink>
      </div>
    </ScreenFrame>
  );
}
