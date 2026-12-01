import apiClient from './client';

// Rights-valuation report: how a tracked movie performed against comparable
// films (similar budget, similar rating, same genre and scale, the lead
// actor's / director's / music director's other films) plus its live social
// reach, for a production house negotiating OTT / satellite rights.
// Owner-scoped (404 for a movie the caller doesn't own) and gated by
// INTELLIGENCE_REPORT. See AuraService RightsValuationReportController.
const TIMEOUT = 120000;

export const rightsValuationService = {
  // GET /api/movies/{id}/rights-valuation-report
  // Response: { entitled, requiredTier, data: RightsValuationReportResponse | null, preview }
  getReport: (movieId, { currency = 'INR', lookbackYears } = {}) =>
    apiClient.get(`/movies/${movieId}/rights-valuation-report`, {
      params: { currency, lookbackYears },
      timeout: TIMEOUT,
    }),
};
