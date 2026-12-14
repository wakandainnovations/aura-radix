import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./client', () => ({
  default: { get: vi.fn() },
}));

import apiClient from './client';
import { rightsValuationService } from './rightsValuationService';

describe('rightsValuationService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('getReport() calls the movie endpoint with params and returns the envelope', async () => {
    apiClient.get.mockResolvedValue({ entitled: true, requiredTier: 'PRO', data: { currency: 'USD' }, preview: null });
    const res = await rightsValuationService.getReport(42, { currency: 'USD', lookbackYears: 5 });
    expect(apiClient.get).toHaveBeenCalledWith('/movies/42/rights-valuation-report', expect.objectContaining({
      params: { currency: 'USD', lookbackYears: 5 },
    }));
    expect(res).toEqual({ entitled: true, requiredTier: 'PRO', data: { currency: 'USD' }, preview: null });
  });

  it('getReportPdf() requests a blob and returns it', async () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    apiClient.get.mockResolvedValue(pdf);
    const res = await rightsValuationService.getReportPdf(7);
    expect(apiClient.get).toHaveBeenCalledWith('/movies/7/rights-valuation-report/pdf', expect.objectContaining({
      params: { currency: 'INR', lookbackYears: undefined }, responseType: 'blob',
    }));
    expect(res).toBe(pdf);
  });

  it('getReportPdf() rejects with the required tier when the server returns a locked envelope', async () => {
    const json = new Blob([JSON.stringify({ entitled: false, requiredTier: 'PRO', data: null })], { type: 'application/json' });
    apiClient.get.mockResolvedValue(json);
    await expect(rightsValuationService.getReportPdf(7)).rejects.toMatchObject({ status: 403, requiredTier: 'PRO' });
  });
});
