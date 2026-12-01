import { entityService } from '../../../api/entityService';
import { rightsValuationService } from '../../../api/rightsValuationService';
import { formatInr } from '../aiinsights/investmentAdvisorUtils';
import { formatCompact } from '../formatCompact';
import { ReportNotEntitledError } from './movieReport';
import { createReportId, saveReport } from './reportsStore';

// The movie report the Reports page generates: the backend's rights-valuation
// report (the movie against comparable films, plus its live social reach),
// drawn as the buyer-facing PDF in rightsValuationReportPdf.js. Only the
// report's data and a small poster thumbnail are saved; the PDF is rebuilt
// from them on open, so old reports pick up layout fixes.

export const RIGHTS_VALUATION_KIND = 'rights-valuation';

// The watch-outs and this movie's own data gaps are internal negotiation prep
// that the buyer PDF leaves out on purpose; they never need to sit in a report
// that gets shared.
export function slimRightsValuationReport(data) {
  const { negotiationWatchouts: _watchouts, dataLimitations: _gaps, ...rest } = data;
  return rest;
}

export function createRightsValuationReport({ data, movieId, preparedBy, poster = null }) {
  return {
    id: createReportId(),
    kind: RIGHTS_VALUATION_KIND,
    title: data.movie?.name ?? 'Movie report',
    movieId: movieId ?? data.movie?.entityId ?? null,
    createdAt: new Date().toISOString(),
    preparedBy: preparedBy || null,
    poster,
    data: slimRightsValuationReport(data),
  };
}

// The poster as a small JPEG data URL (~20-40 KB), so it can live in
// localStorage with the report. Null when the movie has no poster or the
// browser can't draw it.
const POSTER_WIDTH = 360;
async function posterThumbnail(imageUrl) {
  if (!imageUrl || typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  try {
    const blob = await entityService.getImage(imageUrl);
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, POSTER_WIDTH / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

// Builds the report for one movie and saves it. Saving happens here, not in a
// component callback, so the report still lands in Reports if the user
// navigates away while it's generating.
export async function generateRightsValuationReport({ movie, username }) {
  const [response, poster] = await Promise.all([
    rightsValuationService.getReport(movie.id),
    posterThumbnail(movie.imageUrl ?? `/entities/movie/${movie.id}/image`),
  ]);
  if (!response?.entitled || !response.data) throw new ReportNotEntitledError(response?.requiredTier);
  const report = createRightsValuationReport({ data: response.data, movieId: movie.id, preparedBy: username, poster });
  saveReport(username, report);
  return report;
}

// Same name the backend gives the PDF: "gd-naidu-rights-valuation-report.pdf".
export function rightsValuationFileName(report) {
  const slug = String(report.data?.movie?.name ?? report.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'movie'}-rights-valuation-report.pdf`;
}

const ratio = (v) => (v == null || !Number.isFinite(v) ? null : `${v.toFixed(2)}x`);
const money = (v, currency) => {
  if (v == null || !Number.isFinite(v)) return null;
  if (currency === 'USD') return Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1e3)}K`;
  return formatInr(v);
};

// One-line summary for the Reports table and the WhatsApp message.
export function rightsValuationSummary(data = {}) {
  const m = data.movie ?? {};
  const upcoming = m.releaseStatus === 'UPCOMING';
  const reach = data.socialReach ?? {};
  const videoViews = m.totalVideoViews ?? m.trailerViews;
  const facts = upcoming
    ? [
        m.daysToRelease != null && `${m.daysToRelease} days to release`,
        videoViews > 0 && `${formatCompact(videoViews)} video views`,
        reach.posts > 0 && `${formatCompact(reach.posts)} posts`,
      ]
    : [
        money(m.worldwideGross, data.currency) && `Gross ${money(m.worldwideGross, data.currency)}`,
        ratio(m.returnOnBudget) && `${ratio(m.returnOnBudget)} return`,
        m.audienceRating != null && `${m.audienceRating.toFixed(1)}/10`,
        m.worldwideGross == null && reach.posts > 0 && `${formatCompact(reach.posts)} posts`,
      ];
  return {
    upcoming,
    statusLabel: upcoming ? 'Pre-release' : 'Released',
    figures: facts.filter(Boolean),
    sellingPoints: data.sellingPoints ?? [],
    cohorts: (data.peerCohorts ?? []).length,
  };
}

export function rightsValuationShareText(report) {
  const data = report.data ?? {};
  const s = rightsValuationSummary(data);
  const date = new Date(report.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return [
    `FRAMEHOUSE Rights Valuation Report: ${report.title} (${date})`,
    s.figures.join(' · '),
    ...s.sellingPoints.slice(0, 3).map((p) => `• ${p}`),
    'Full report attached as PDF.',
  ].filter(Boolean).join('\n');
}
