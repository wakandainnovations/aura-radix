import apiClient from './client';

// Rights-valuation report: how a tracked movie performed against comparable
// films (similar budget, similar rating, same genre and scale, the lead
// actor's / director's / music director's other films) plus its live social
// reach, for a production house negotiating OTT / satellite rights.
// Owner-scoped (404 for a movie the caller doesn't own) and gated by
// INTELLIGENCE_REPORT. See AuraService RightsValuationReportController.
//
// Both endpoints take: currency ('INR' default | 'USD') and lookbackYears (1-25, default 8).
const TIMEOUT = 120000;

// Blob.text() is missing in some environments (older Safari, jsdom); fall back to FileReader.
const readBlobText = (blob) => (typeof blob.text === 'function'
  ? blob.text()
  : new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  }));

export const rightsValuationService = {
  // GET /api/movies/{id}/rights-valuation-report
  // Response: { entitled, requiredTier, data: RightsValuationReportResponse | null, preview }
  getReport: (movieId, { currency = 'INR', lookbackYears } = {}) =>
    apiClient.get(`/movies/${movieId}/rights-valuation-report`, {
      params: { currency, lookbackYears },
      timeout: TIMEOUT,
    }),

  // GET /api/movies/{id}/rights-valuation-report/pdf
  // Response: binary application/pdf (Blob), the server-rendered buyer-facing PDF.
  // An unentitled caller instead gets a JSON EntitledResponse (200), which arrives
  // as a JSON Blob; it is surfaced as a 403-style error naming the required tier.
  getReportPdf: async (movieId, { currency = 'INR', lookbackYears } = {}) => {
    const blob = await apiClient.get(`/movies/${movieId}/rights-valuation-report/pdf`, {
      params: { currency, lookbackYears },
      responseType: 'blob',
      timeout: TIMEOUT,
    });
    if (blob?.type && blob.type.includes('application/json')) {
      let requiredTier = null;
      try {
        requiredTier = JSON.parse(await readBlobText(blob))?.requiredTier ?? null;
      } catch {
        // ignore; fall through to the generic locked message
      }
      throw {
        status: 403,
        requiredTier,
        message: `The rights valuation PDF requires the ${requiredTier || 'upgraded'} plan.`,
      };
    }
    return blob;
  },
};
