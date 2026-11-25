import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ReportOverview } from '../core/overview';
import {
  MetricHelp,
  ModelSnapshots,
  estimatedDurationHelp,
} from './components/MetricHelp';
import { ModelPerformanceChart } from './components/ModelPerformanceChart';
import {
  type ModelSortKey,
  type ModelSummary,
  resultStatusLabels,
  sortModels,
  testcasePath,
} from './types';

const columns = [
  { key: 'model', label: 'Model' },
  { key: 'score', label: 'Score' },
  { key: 'totalTokens', label: 'Total Tokens', unit: 'tokens' },
  { key: 'inputTokens', label: 'Input Tokens', unit: 'tokens' },
  { key: 'outputTokens', label: 'Output Tokens', unit: 'tokens' },
  {
    key: 'estimatedCost',
    label: 'Estimated Cost',
    unit: 'USD',
    help: 'For each testcase whose final attempt returned a prediction or refusal, cost is input tokens × input price + output tokens × output price for that attempt. Prices are in USD per token. Complete token usage is required when either rate is nonzero. When both rates are zero, the cost is $0 even with missing usage. Cache discounts and long-context surcharges are excluded.',
  },
  {
    key: 'estimatedElapsedTime',
    label: 'Estimated Model Duration',
    unit: 'seconds',
    help: estimatedDurationHelp,
  },
  {
    key: 'duration',
    label: 'Measured Duration',
    unit: 'seconds',
    help: 'Actual elapsed time of the final attempt for each testcase that returns a prediction or refusal, including incorrect answers. Covers image preparation, model requests, provider and network delays, and local processing within that attempt.',
  },
  {
    key: 'synthesisScore',
    label: 'Synthesis Score',
    help: (
      <>
        <span>
          Reflects the balance of score, speed, and cost. It is the percentage
          of the full-scale radar triangle covered by the model's triangle.
        </span>
        <span className="model-metric-help-formula">
          Synthesis Score = (x × y + y × z + z × x) ÷ 300
        </span>
        <span>
          x, y, and z are the radar chart's 0–100 values for Score, Speed, and
          Affordability (cases per $1), respectively.
        </span>
      </>
    ),
  },
] as const;

function formatLocalTimestamp(timestamp: number) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return 'Invalid Date';
  const year = String(date.getFullYear()).padStart(4, '0');
  const [month, day, hour, minute, second] = [
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ].map((part) => String(part).padStart(2, '0'));
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

function Reference({ model }: { model: ModelSummary }) {
  const ref = model.reference;
  if (!ref) return <span>No reference data</span>;
  const performance = ref.performance;
  const pricing = ref.pricing;
  return (
    <details>
      <summary>{ref.source}</summary>
      <div className="model-breakdown-reference-details">
        <p>
          {performance ? 'Performance reference' : 'Pricing only'} ·{' '}
          {(performance?.observedAt ?? ref.observedAt).slice(0, 10)}
        </p>
        {performance ? (
          <p>
            {'responseLatencyMs' in performance
              ? `${(performance.responseLatencyMs / 1000).toFixed(2)} s per call`
              : `TTFT ${(performance.timeToFirstTokenMs / 1000).toFixed(2)} s · ${performance.outputTokensPerSecond.toLocaleString('en-US', { maximumFractionDigits: 2 })} tokens/s`}
          </p>
        ) : (
          <p>No performance reference for this model version.</p>
        )}
        {pricing ? (
          <p>
            $
            {(pricing.inputPerToken * 1_000_000).toLocaleString('en-US', {
              maximumSignificantDigits: 12,
            })}{' '}
            in / $
            {(pricing.outputPerToken * 1_000_000).toLocaleString('en-US', {
              maximumSignificantDigits: 12,
            })}{' '}
            out per 1M tokens
          </p>
        ) : (
          <p>No pricing reference for this model version.</p>
        )}
        {ref.note && <p>{ref.note}</p>}
        <a href={ref.url} target="_blank" rel="noreferrer">
          Source ↗
        </a>
        {performance && 'url' in performance && performance.url && (
          <p>
            <a href={performance.url} target="_blank" rel="noreferrer">
              Performance source ↗
            </a>
          </p>
        )}
        {performance &&
          'timeToFirstTokenUrl' in performance &&
          performance.timeToFirstTokenUrl && (
            <p>
              <a
                href={performance.timeToFirstTokenUrl}
                target="_blank"
                rel="noreferrer"
              >
                TTFT source ↗
              </a>
            </p>
          )}
      </div>
    </details>
  );
}

export function Performance({
  overview,
  firstTestcase,
  onOpenTestcase,
  onShowTestcase,
}: {
  overview: ReportOverview;
  firstTestcase?: string;
  onOpenTestcase: () => void;
  onShowTestcase: (path: string) => void;
}) {
  const { chart, matrix } = overview;
  const { models } = chart.radar;
  const [sort, setSort] = useState<{
    key: ModelSortKey;
    direction: 'ascending' | 'descending';
  }>({ key: 'model', direction: 'descending' });
  const sorted = useMemo(
    () => sortModels(models, sort.key, sort.direction),
    [models, sort],
  );
  return (
    <>
      <ModelPerformanceChart
        chart={chart}
        firstTestcase={firstTestcase}
        onOpenTestcase={onOpenTestcase}
      />
      <TestcaseMatrix matrix={matrix} onShowTestcase={onShowTestcase} />
      <section
        className="model-breakdown"
        aria-labelledby="model-breakdown-title"
      >
        <header className="model-breakdown-heading">
          <h2 id="model-breakdown-title">Model Performance Breakdown</h2>
        </header>
        <section
          className="model-breakdown-scroll"
          aria-label="Model performance metrics"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: The wide table supports keyboard scrolling.
          tabIndex={0}
        >
          <table
            className="model-breakdown-table"
            aria-labelledby="model-breakdown-title"
          >
            <thead>
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      sort.key === column.key ? sort.direction : 'none'
                    }
                  >
                    <div className="model-breakdown-column-header">
                      <button
                        type="button"
                        className="model-breakdown-sort"
                        aria-label={`${column.label}${'unit' in column ? ' Avg.' : ''}`}
                        onClick={() =>
                          setSort((current) => ({
                            key: column.key,
                            direction:
                              current.key === column.key
                                ? current.direction === 'ascending'
                                  ? 'descending'
                                  : 'ascending'
                                : column.key === 'score' ||
                                    column.key === 'synthesisScore'
                                  ? 'descending'
                                  : 'ascending',
                          }))
                        }
                      >
                        <span>
                          {column.key === 'synthesisScore'
                            ? 'Synthesis'
                            : column.label}
                        </span>
                        <span
                          className="model-breakdown-sort-icon"
                          aria-hidden="true"
                        >
                          {sort.key !== column.key
                            ? '↕'
                            : sort.direction === 'ascending'
                              ? '↑'
                              : '↓'}
                        </span>
                      </button>
                      {('unit' in column || 'help' in column) && (
                        <span className="model-breakdown-header-note">
                          {'unit' in column && 'Avg.'}
                          {column.key === 'synthesisScore' && 'Score'}
                          {'help' in column && (
                            <MetricHelp
                              label={column.label}
                              text={column.help}
                              average={'unit' in column}
                            />
                          )}
                        </span>
                      )}
                    </div>
                  </th>
                ))}
                <th scope="col">Reference</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((model) => (
                <tr key={model.model}>
                  <th scope="row">
                    <Link
                      className="model-breakdown-name"
                      to={testcasePath(firstTestcase, model.model)}
                      onClick={onOpenTestcase}
                    >
                      {model.model}
                    </Link>
                    <small>
                      <ModelSnapshots ids={model.snapshotIds} />
                    </small>
                    {model.startTimeRange && (
                      <small title="Testcase start times in your local time">
                        {model.startTimeRange
                          .map(formatLocalTimestamp)
                          .join(' ~ ')}
                      </small>
                    )}
                  </th>
                  <td>
                    <strong
                      className="model-breakdown-score"
                      title="Score = correct results ÷ available final results × 100. Errors receive zero credit; missing results are excluded."
                    >
                      {model.score === null ? '—' : model.score.toFixed(1)}
                    </strong>
                    <small>
                      {model.passed} / {model.count} correct
                    </small>
                    {model.missing > 0 && (
                      <small>{model.missing} missing results</small>
                    )}
                    {model.errors > 0 && <small>{model.errors} errors</small>}
                  </td>
                  {columns
                    .filter((column) => 'unit' in column)
                    .map((column) => {
                      const metric = model[column.key];
                      return (
                        <td key={column.key}>
                          {metric.average === null
                            ? '—'
                            : column.unit === 'seconds'
                              ? `${(metric.average / 1000).toFixed(2)} s`
                              : column.unit === 'USD'
                                ? `$${metric.average.toFixed(6)}`
                                : metric.average.toLocaleString('en-US', {
                                    maximumFractionDigits: 0,
                                  })}
                          {metric.count !== model.count && (
                            <small>
                              {metric.count} / {model.count} valid results
                            </small>
                          )}
                          {column.key === 'totalTokens' &&
                            (model.usage.partial > 0 ||
                              model.usage.missing > 0) && (
                              <small>
                                {model.usage.complete} complete ·{' '}
                                {model.usage.partial} partial ·{' '}
                                {model.usage.missing} missing usage
                              </small>
                            )}
                        </td>
                      );
                    })}
                  <td>{model.synthesisScore?.toFixed(1) ?? '—'}</td>
                  <td className="model-breakdown-reference">
                    <Reference model={model} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </section>
    </>
  );
}

const matrixSymbols = { passed: '✓', failed: '×', error: '!', missing: '–' };

function TestcaseMatrix({
  matrix,
  onShowTestcase,
}: {
  matrix: ReportOverview['matrix'];
  onShowTestcase: (path: string) => void;
}) {
  const { search } = useLocation();
  const selectedModel = new URLSearchParams(search).get('model') ?? undefined;
  const [filter, setFilter] = useState('all');
  const { models, rows, counts, scoreDeviation } = matrix;
  const visible =
    filter === 'all' ? rows : rows.filter((row) => row.status === filter);
  return (
    <section
      className="testcase-matrix"
      aria-labelledby="testcase-results-title"
    >
      <header className="testcase-matrix-heading">
        <div className="matrix-title">
          <h2 id="testcase-results-title">Testcase Score Overview</h2>
          <span
            className="matrix-score-spread"
            title="Population standard deviation of available model scores. Each model has equal weight; filters do not change this value."
          >
            Score Std. Dev.
            <strong>
              {scoreDeviation === null ? '—' : scoreDeviation.toFixed(2)} points
            </strong>
          </span>
        </div>
        <div className="matrix-legend" aria-label="Result Colors">
          {(['passed', 'failed', 'error', 'missing'] as const).map((status) => (
            <span
              key={status}
              title={
                status === 'error'
                  ? 'No scorable answer. The request failed, timed out, or returned a response that could not be parsed.'
                  : undefined
              }
            >
              <span className={`matrix-swatch ${status}`} aria-hidden="true" />
              {resultStatusLabels[status]}
            </span>
          ))}
        </div>
      </header>
      <fieldset className="matrix-filters" aria-label="Filter testcase results">
        {(
          [
            { value: 'all', label: 'All testcases' },
            { value: 'all-passed', label: 'All passed' },
            { value: 'all-failed', label: 'All failed' },
            { value: 'incomplete', label: 'Missing results' },
          ] as const
        ).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className="matrix-filter"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label} ({counts[value]})
          </button>
        ))}
      </fieldset>
      <section
        className="matrix-scroll"
        aria-label="Testcase Score Overview"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The wide matrix supports keyboard scrolling.
        tabIndex={0}
      >
        <table
          className="result-matrix"
          style={{ minWidth: 284 + models.length * 84 }}
        >
          <colgroup>
            <col style={{ width: 220 }} />
            <col style={{ width: 64 }} />
            {models.map((model) => (
              <col key={model} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Testcase</th>
              <th scope="col">Passed</th>
              {models.map((model) => (
                <th key={model} scope="col" className="matrix-model">
                  {model}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ name, cells, passed, status }) => (
              <tr key={name} data-status={status}>
                <th scope="row">
                  <button
                    type="button"
                    className="matrix-case-link"
                    aria-haspopup="dialog"
                    onClick={() =>
                      onShowTestcase(testcasePath(name, selectedModel))
                    }
                  >
                    {name}
                  </button>
                </th>
                <td className="matrix-pass-count">
                  <span title={`${passed} of ${models.length} models passed`}>
                    {passed} / {models.length}
                  </span>
                </td>
                {cells.map((outcome, index) => {
                  const label = `${name} · ${models[index]} · ${resultStatusLabels[outcome]}`;
                  return (
                    <td key={models[index]}>
                      <button
                        type="button"
                        className={`matrix-cell ${outcome}`}
                        aria-haspopup="dialog"
                        onClick={() =>
                          onShowTestcase(testcasePath(name, models[index]))
                        }
                        title={label}
                        aria-label={label}
                      >
                        {matrixSymbols[outcome]}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {!visible.length && (
        <p className="list-empty">No testcases match this filter.</p>
      )}
    </section>
  );
}
