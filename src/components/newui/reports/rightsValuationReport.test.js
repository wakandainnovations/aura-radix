import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/rightsValuationService', () => ({
  rightsValuationService: { getReport: vi.fn() },
}));
vi.mock('../../../api/entityService', () => ({
  entityService: { getImage: vi.fn() },
}));

import { jsPDF } from 'jspdf';
import { rightsValuationService } from '../../../api/rightsValuationService';
import { ReportNotEntitledError } from './movieReport';
import { loadReports } from './reportsStore';
import { reportFileName, reportShareText } from './reportPdf';
import {
  createRightsValuationReport,
  generateRightsValuationReport,
  rightsValuationSummary,
} from './rightsValuationReport';
import {
  heatmap,
  kpis,
  money,
  renderRightsValuationPdf,
  strongestRankings,
  theCase,
} from './rightsValuationReportPdf';

const metric = (metricKey, label, unit, value, peerMedian, peerTopQuartile, percentile, rank, peersWithData) => ({
  metric: metricKey, label, unit, value, peerMedian, peerTopQuartile, percentile, rank, peersWithData,
});

// Shaped like the Karuppu sample.
const released = {
  movie: {
    entityId: 31, name: 'Karuppu', language: 'Tamil', genre: 'Action, Fantasy', releaseDate: '2026-04-15', releaseStatus: 'RELEASED',
    director: 'RJ Balaji', leadActor: 'Suriya', musicDirector: 'Sai Abhyankkar', runtimeMinutes: 152, cbfcRating: 'UA',
    releaseLanguages: ['Tamil'], productionCompanies: 'Dream Warrior Pictures',
    budget: 1.5191e9, worldwideGross: 2.9384e9, returnOnBudget: 1.93, audienceRating: 6.1,
    trailerViews: 10_620_000, totalVideoViews: 10_620_000, trailerComments: 1700,
  },
  currency: 'INR',
  sellingPoints: ['Worldwide gross of ₹293.84 Cr ranks #1 against 8 of Suriya\'s previous films.'],
  negotiationWatchouts: ['Audience rating below same-genre median'],
  dataLimitations: ['No comparable films were found for: RJ Balaji\'s previous films.'],
  peerCohorts: [
    {
      kind: 'SIMILAR_BUDGET', label: 'Similar-budget Tamil films', criteria: 'Original Tamil releases since 2018', peerCount: 29,
      outcomes: { filmsWithGross: 29, medianGross: 1.5096e9, topQuartileGross: 3.1865e9, medianReturnOnBudget: 0.96, hits: 8, classified: 29, hitRate: 28 },
      metrics: [
        metric('worldwideGross', 'Worldwide gross', 'MONEY', 2.9384e9, 1.5096e9, 3.1865e9, 69, 10, 29),
        metric('returnOnBudget', 'Return on budget', 'RATIO', 1.93, 0.96, 1.86, 76, 8, 29),
        metric('audienceRating', 'Audience rating', 'RATING', 6.1, 6.2, 6.7, 47, 16, 29),
        metric('teaserViews', 'Teaser views', 'COUNT', null, 7.45e6, 1.897e7, null, null, 6),
      ],
      closestPeers: [
        { title: 'Vikram', releaseDate: '2022-06-02', budget: 1.46e9, worldwideGross: 5.14e9, returnOnBudget: 3.53, audienceRating: 8.3, verdict: 'hit', outgrossedByThisMovie: false },
        { title: 'Thangalaan', releaseDate: '2024-08-15', budget: 1.41e9, worldwideGross: 9.5e8, returnOnBudget: 0.67, audienceRating: 6.5, verdict: 'flop', outgrossedByThisMovie: true, totalVideoViews: 2.5e7 },
      ],
    },
    {
      kind: 'SAME_LEAD_ACTOR', label: "Suriya's previous films", criteria: 'The last 8 films led by Suriya', peerCount: 8,
      outcomes: { filmsWithGross: 8, medianGross: 1.1095e9, topQuartileGross: 1.303e9, medianReturnOnBudget: 1.27, hits: 0, classified: 8, hitRate: 0 },
      metrics: [
        metric('worldwideGross', 'Worldwide gross', 'MONEY', 2.9384e9, 1.1095e9, 1.303e9, 100, 1, 8),
        metric('returnOnBudget', 'Return on budget', 'RATIO', 1.93, 1.27, 1.5, 100, 1, 8),
      ],
      closestPeers: [],
    },
  ],
  socialReach: {
    posts: 1067, views: 625_700, likes: 18_100, comments: 260, shares: 0, engagement: 18_300, engagementPerPost: 17.17, positiveShare: 6.2,
    platforms: [{ platform: 'X', posts: 731, views: 625_700, engagement: 18_300 }, { platform: 'YOUTUBE', posts: 336, views: 0, engagement: 0 }],
    trackedPeerCount: 19,
    peerComparison: [metric('engagement', 'Social engagement (likes, comments, shares)', 'COUNT', 18_300, 415, 5500, 100, 1, 19)],
  },
  methodologyNotes: ['Money is stored in USD and shown in INR.'],
  generatedAt: '2026-11-24T11:17:00Z',
};
const upcoming = {
  ...released,
  movie: { entityId: 32, name: 'Next One', language: 'Tamil', releaseStatus: 'UPCOMING', daysToRelease: 12, trailerViews: 3.1e7, totalVideoViews: 3.1e7 },
  peerCohorts: [],
  socialReach: { posts: 1200, views: 0, platforms: [], peerComparison: [], trackedPeerCount: 0 },
  sellingPoints: [],
};

describe('rights valuation report', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('keeps the internal watch-outs and data gaps out of the saved report', () => {
    const report = createRightsValuationReport({ data: released, movieId: 31, preparedBy: 'asha' });
    expect(report.kind).toBe('rights-valuation');
    expect(report.title).toBe('Karuppu');
    expect(report.data.negotiationWatchouts).toBeUndefined();
    expect(report.data.dataLimitations).toBeUndefined();
  });

  it('summarises released and upcoming films for the Reports table', () => {
    expect(rightsValuationSummary(released)).toMatchObject({ statusLabel: 'Released', figures: ['Gross ₹294 Cr', '1.93x return', '6.1/10'] });
    expect(rightsValuationSummary(upcoming)).toMatchObject({ statusLabel: 'Pre-release', figures: ['12 days to release', '31M video views', '1.2K posts'] });
  });

  it('uses the backend file name and keeps internal notes out of the share text', () => {
    const report = { ...createRightsValuationReport({ data: released, movieId: 31 }), createdAt: '2026-12-01T06:00:00Z' };
    expect(reportFileName(report)).toBe('karuppu-rights-valuation-report.pdf');
    const text = reportShareText(report);
    expect(text).toContain('FRAMEHOUSE Rights Valuation Report: Karuppu');
    expect(text).not.toContain('below same-genre median');
  });

  it('generates and saves the report', async () => {
    rightsValuationService.getReport.mockResolvedValue({ entitled: true, data: released });
    const report = await generateRightsValuationReport({ movie: { id: 31, name: 'Karuppu' }, username: 'asha' });
    expect(rightsValuationService.getReport).toHaveBeenCalledWith(31);
    expect(loadReports('asha').map((r) => r.id)).toEqual([report.id]);
  });

  it('reports the required tier when the caller is not entitled', async () => {
    rightsValuationService.getReport.mockResolvedValue({ entitled: false, requiredTier: 'DIAMOND', data: null });
    const error = await generateRightsValuationReport({ movie: { id: 31 }, username: 'asha' }).catch((e) => e);
    expect(error).toBeInstanceOf(ReportNotEntitledError);
    expect(error.requiredTier).toBe('DIAMOND');
    expect(loadReports('asha')).toEqual([]);
  });
});

describe('rights valuation PDF content', () => {
  it('formats money like the sample', () => {
    expect(money(1.5191e9, 'INR')).toBe('₹151.91 Cr');
    expect(money(2.9384e9, 'INR', { short: true })).toBe('₹294 Cr');
    expect(money(9.73e8, 'INR', { short: true })).toBe('₹97.3 Cr');
  });

  it('leads with the strongest fact and where it ranks', () => {
    expect(theCase(released)).toBe(
      "Returned 1.93x its budget: the best result of Suriya's last nine films, and top-quartile for similar-budget Tamil releases.",
    );
  });

  it('falls back to a selling point, then a neutral line', () => {
    expect(theCase({ ...upcoming, sellingPoints: ['Strong track record.'] })).toBe('Strong track record.');
    expect(theCase(upcoming)).toBe('Benchmarked against tracked movies in the same language.');
  });

  it('ranks each metric once, at its best, strongest first', () => {
    const rows = strongestRankings(released);
    expect(rows.map((r) => [r.metric, r.rank, r.peersWithData, r.noun])).toEqual([
      ['engagement', 1, 19, 'tracked Tamil movies'],
      ['worldwideGross', 1, 8, "Suriya's previous films"],
      ['returnOnBudget', 1, 8, "Suriya's previous films"],
    ]);
  });

  it('picks the first five KPIs the report has', () => {
    expect(kpis(released).map((k) => [k.label, k.value])).toEqual([
      ['Budget', '₹151.91 Cr'], ['Worldwide gross', '₹293.84 Cr'], ['Return on budget', '1.93x'],
      ['Audience rating', '6.1/10'], ['Trailer views', '10.62M'],
    ]);
  });

  it('maps cohorts against the metrics the film has', () => {
    const map = heatmap(released);
    expect(map.columns.map((c) => c.metric)).toEqual(['worldwideGross', 'returnOnBudget', 'audienceRating']);
    expect(map.rows.map((r) => r.cells)).toEqual([[69, 76, 47], [100, 100, null]]);
    expect(heatmap(upcoming)).toBeNull();
  });

  it('renders released and upcoming reports to a multi-page PDF', async () => {
    for (const data of [released, upcoming]) {
      const blob = await renderRightsValuationPdf(jsPDF, { title: data.movie.name, data });
      expect(blob.type).toBe('application/pdf');
      expect(blob.size).toBeGreaterThan(1000);
    }
  });
});
