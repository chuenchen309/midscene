import { mean, meanBy, orderBy } from 'es-toolkit';
import type { ReportSummary, Result } from './schemas';
import { median } from './summary';

type ModelSummary = ReportSummary['models'][number];

export type ModelBadge = 'score' | 'speed' | 'cost' | 'balance';

export type ReportScatterPoint = {
  model: string;
  value: number;
  score: number;
  estimatedCostUsd: number | null;
  synthesisScore: number | null;
  badges: ModelBadge[];
  color: string;
  icon?: string;
};

export type ResultStatus = 'missing' | 'error' | 'passed' | 'failed';

export function resultStatus(result?: Pick<Result, 'output'>): ResultStatus {
  if (!result) return 'missing';
  if (result.output.type === 'ERROR') return 'error';
  return result.output.correct ? 'passed' : 'failed';
}

function buildModelRadar(models: ModelSummary[]) {
  const dimensions = [
    { label: 'Score', key: 'score' as const, unit: '' },
    {
      label: 'Affordability',
      key: 'affordability' as const,
      unit: 'cases / $1',
    },
    {
      label: 'Speed',
      key: 'speed' as const,
      unit: 'cases / min',
    },
  ].map((dimension) => {
    const values = models
      .map((model) => model[dimension.key])
      .filter(
        (value): value is number =>
          value !== null &&
          Number.isFinite(value) &&
          (dimension.key === 'score' ? value >= 0 && value <= 100 : value > 0),
      )
      .sort((a, b) => a - b);
    return {
      ...dimension,
      minimum: dimension.key === 'score' ? 60 : values[0],
      maximum: dimension.key === 'score' ? 100 : values.at(-1),
      p50: median(values),
    };
  });
  const radarModels = models.map((model) => {
    const free = model.estimatedCost.average === 0;
    const data = dimensions.map(({ label, key, minimum, maximum, p50 }) => {
      const [value, reference] = [model[key], p50].map((value) =>
        value === null ||
        !Number.isFinite(value) ||
        maximum === undefined ||
        minimum === undefined ||
        (key !== 'score' && value <= 0)
          ? null
          : key === 'score'
            ? Math.min(
                100,
                Math.max(0, ((value - minimum) / (maximum - minimum)) * 100),
              )
            : maximum === minimum
              ? 100
              : ((Math.log10(value) - Math.log10(minimum)) /
                  (Math.log10(maximum) - Math.log10(minimum))) *
                100,
      );
      return key === 'affordability' && free
        ? { metric: 'Free', value: 100, p50: reference }
        : { metric: label, value, p50: reference };
    });
    const [score, affordability, speed] = data.map(({ value }) =>
      Number.isFinite(value) ? value : null,
    );
    // All three axis gaps are 120°, so the sine factor cancels in the
    // ratio of the filled triangle to the full-scale triangle.
    const synthesisScore =
      score === null || affordability === null || speed === null
        ? null
        : (score * affordability + affordability * speed + speed * score) / 300;
    const available = synthesisScore !== null;
    const title = [
      model.model,
      ...dimensions.map(({ label, key, unit }) => {
        const value = model[key];
        if (key === 'affordability' && free) return `${label}: Free ($0)`;
        if (value === null) return `${label}: Unavailable`;
        return `${label}: ${value.toLocaleString('en-US', { maximumFractionDigits: key === 'score' ? 1 : 0 })}${unit ? ` ${unit}` : ''}`;
      }),
      ...(!available
        ? [
            model.estimatedElapsedTime.average === 0
              ? 'Model duration is zero; speed unavailable'
              : !model.reference
                ? 'Missing pricing and performance data'
                : model.usage.complete === 0
                  ? 'No complete token usage'
                  : 'Cost or speed estimate unavailable',
          ]
        : []),
    ].join('\n');
    return { ...model, data, available, title, free, synthesisScore };
  });
  return {
    models: radarModels,
    scoreP50: dimensions[0].p50,
    hasReference: dimensions.every(({ p50 }) => p50 !== null),
  };
}

function familyWinners(models: ModelSummary[]) {
  const winners = new Map<string, ModelSummary[]>();
  for (const model of models) {
    if (model.score === null || !Number.isFinite(model.score)) continue;
    const family = winners.get(model.family);
    const best = family?.[0];
    const comparison = best
      ? model.score - (best.score ?? Number.NEGATIVE_INFINITY) ||
        (model.speed ?? Number.NEGATIVE_INFINITY) -
          (best.speed ?? Number.NEGATIVE_INFINITY) ||
        (best.estimatedCost.average ?? Number.POSITIVE_INFINITY) -
          (model.estimatedCost.average ?? Number.POSITIVE_INFINITY)
      : 1;
    if (comparison > 0) winners.set(model.family, [model]);
    else if (!comparison) family?.push(model);
  }
  return [...winners.values()].flat().map(({ model }) => model);
}

export function calculateReportChart(models: ModelSummary[]) {
  const radar = buildModelRadar(models);
  const points = radar.models
    .flatMap<ReportScatterPoint>((model) => {
      const { estimatedElapsedTime, score } = model;
      if (
        estimatedElapsedTime.average === null ||
        !Number.isFinite(estimatedElapsedTime.average) ||
        estimatedElapsedTime.average < 0 ||
        score === null ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 100
      )
        return [];
      return [
        {
          model: model.model,
          value: estimatedElapsedTime.average / 1000,
          score,
          estimatedCostUsd: model.estimatedCost.average,
          synthesisScore: model.synthesisScore,
          badges: [],
          color: model.color,
          ...(model.icon ? { icon: model.icon } : {}),
        },
      ];
    })
    // SVG renders later models on top when points overlap.
    .sort(
      (a, b) =>
        a.score - b.score ||
        b.value - a.value ||
        (b.estimatedCostUsd ?? Number.POSITIVE_INFINITY) -
          (a.estimatedCostUsd ?? Number.POSITIVE_INFINITY) ||
        a.model.localeCompare(b.model),
    );
  const cost = (point: ReportScatterPoint) =>
    point.estimatedCostUsd ?? Number.POSITIVE_INFINITY;
  const synthesis = (point: ReportScatterPoint) =>
    point.synthesisScore ?? Number.NEGATIVE_INFINITY;
  const [highestScore] = orderBy(
    points,
    ['score', 'value', cost, 'model'],
    ['desc', 'asc', 'asc', 'asc'],
  );
  const [fastest] = orderBy(
    points,
    ['value', 'score', cost, 'model'],
    ['asc', 'desc', 'asc', 'asc'],
  );
  const [lowestCost] = orderBy(
    points,
    [cost, 'score', 'value', 'model'],
    ['asc', 'desc', 'asc', 'asc'],
  );
  const [highestSynthesis] = orderBy(
    points,
    [synthesis, 'score', 'value', cost, 'model'],
    ['desc', 'desc', 'asc', 'asc', 'asc'],
  );
  // The capsule uses the first badge. The tooltip shows every badge earned.
  fastest?.badges.push('speed');
  highestScore?.badges.push('score');
  if (lowestCost && lowestCost.estimatedCostUsd !== null)
    lowestCost.badges.push('cost');
  if (highestSynthesis && highestSynthesis.synthesisScore !== null)
    highestSynthesis.badges.push('balance');

  const scores = models
    .map(({ score }) => score)
    .filter(
      (score): score is number =>
        score !== null && Number.isFinite(score) && score >= 0 && score <= 100,
    );
  const scoreDomain: [number, number] = [
    scores.length ? Math.max(0, Math.min(...scores) - 3) : 0,
    100,
  ];
  const affordability = models.flatMap(({ affordability }) =>
    affordability !== null &&
    Number.isFinite(affordability) &&
    affordability > 0
      ? [affordability]
      : [],
  );
  const budgetBounds: [number, number] = affordability.length
    ? [
        Math.floor(Math.min(...affordability) / 5) * 5,
        Math.ceil(Math.max(...affordability) / 1000) * 1000,
      ]
    : [0, 0];
  return {
    radar,
    scatter: {
      points,
      elapsedTimeP50: median(points.map(({ value }) => value)),
      scoreP50: radar.scoreP50,
      scoreDomain,
    },
    families: [...new Set(models.map(({ family }) => family))].sort((a, b) =>
      a.localeCompare(b, 'en'),
    ),
    familyWinners: familyWinners(models),
    budgetBounds,
  };
}

type MatrixRowStatus = 'all-passed' | 'all-failed' | 'incomplete' | 'mixed';

export function calculateReportOverview({
  summary,
  testcaseNames,
  results,
}: {
  summary: ReportSummary;
  testcaseNames: string[];
  results: Result[];
}) {
  const models = summary.models
    .map(({ model }) => model)
    .sort()
    .reverse();
  const byTestcase = new Map<string, Map<string, ResultStatus>>();
  for (const result of results) {
    const { testcase, displayName } = result.input;
    const cells = byTestcase.get(testcase) ?? new Map<string, ResultStatus>();
    cells.set(displayName, resultStatus(result));
    byTestcase.set(testcase, cells);
  }
  const counts = {
    all: testcaseNames.length,
    'all-passed': 0,
    'all-failed': 0,
    incomplete: 0,
  };
  const rows = [...testcaseNames].sort().map((name) => {
    const outcomes = byTestcase.get(name);
    const cells = models.map((model) => outcomes?.get(model) ?? 'missing');
    const passed = cells.filter((status) => status === 'passed').length;
    const status: MatrixRowStatus =
      !cells.length || cells.includes('missing')
        ? 'incomplete'
        : passed === cells.length
          ? 'all-passed'
          : cells.every((status) => status === 'failed')
            ? 'all-failed'
            : 'mixed';
    if (status !== 'mixed') counts[status]++;
    return { name, cells, passed, status };
  });
  const scores = summary.models.flatMap(({ score }) =>
    score === null ? [] : [score],
  );
  const average = scores.length ? mean(scores) : null;
  const scoreDeviation =
    average === null
      ? null
      : Math.sqrt(meanBy(scores, (score) => (score - average) ** 2));
  return {
    chart: calculateReportChart(summary.models),
    matrix: { models, rows, counts, scoreDeviation },
  };
}

export type ReportChart = ReturnType<typeof calculateReportChart>;
export type ReportOverview = ReturnType<typeof calculateReportOverview>;
