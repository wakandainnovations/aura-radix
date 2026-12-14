import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Scale, Loader2, Sparkles, AlertTriangle, FileDown, Search, Film, Check, ChevronDown,
  TrendingUp, ShieldAlert, Users, Radio, Info, Lock,
} from 'lucide-react';
import { rightsValuationService } from '../../api/rightsValuationService';
import { unwrapEntitlement } from '../../api/entitlement';
import { Section } from './audienceIntelShared';
import GatedFeature from '../licensing/GatedFeature';
import { FEATURE_KEYS } from '../../lib/licensing';

const CURRENCIES = ['INR', 'USD'];
const LOOKBACK_OPTIONS = [3, 5, 8, 10, 15, 25];

// ---------- formatting ----------

function fmtMoney(n, currency) {
  if (n === null || n === undefined) return '—';
  if (currency === 'USD') {
    if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n)}`;
  }
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function fmtCount(n) {
  if (n === null || n === undefined) return '—';
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function fmtRatio(n) {
  return n === null || n === undefined ? '—' : `${n.toFixed(2)}x`;
}

// Format a MetricComparison value according to its unit.
function fmtUnit(n, unit, currency) {
  if (n === null || n === undefined) return '—';
  switch (unit) {
    case 'MONEY': return fmtMoney(n, currency);
    case 'RATIO': return fmtRatio(n);
    case 'RATING': return `${n.toFixed(1)}/10`;
    case 'PERCENT': return `${n.toFixed(1)}%`;
    case 'COUNT': return fmtCount(n);
    default: return String(n);
  }
}

function fmtDate(d) {
  if (!d) return '—';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? String(d) : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function errorMessage(err) {
  if (!err) return null;
  if (err.status === 404) return 'Movie not found, or it is not one of your tracked movies.';
  return err.message || 'Failed to generate the rights valuation report. Please try again.';
}

// ---------- small building blocks ----------

function Stat({ label, value, hint }) {
  return (
    <div className="bg-background border border-border rounded-lg px-3 py-2">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</p>
      <p className="text-sm font-semibold text-foreground mt-0.5 break-words">{value ?? '—'}</p>
      {hint && <p className="text-[10px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

function PercentileBadge({ value }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  const color = value >= 60 ? 'bg-emerald-500/20 text-emerald-400'
    : value <= 40 ? 'bg-red-500/20 text-red-400'
      : 'bg-slate-500/20 text-slate-300';
  return <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${color}`}>P{value}</span>;
}

function BulletList({ items, color = 'text-foreground', marker = '•' }) {
  if (!Array.isArray(items) || items.length === 0) {
    return <p className="text-xs text-muted-foreground pt-3">None.</p>;
  }
  return (
    <ul className="space-y-1.5 pt-3">
      {items.map((t, i) => (
        <li key={i} className={`text-sm ${color} flex gap-2`}>
          <span className="text-muted-foreground">{marker}</span>
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

function MetricTable({ metrics, currency }) {
  if (!Array.isArray(metrics) || metrics.length === 0) {
    return <p className="text-xs text-muted-foreground">No ranked metrics.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-muted-foreground text-left border-b border-border">
            <th className="py-1.5 pr-3 font-medium">Metric</th>
            <th className="py-1.5 pr-3 font-medium text-right">This movie</th>
            <th className="py-1.5 pr-3 font-medium text-right">Peer median</th>
            <th className="py-1.5 pr-3 font-medium text-right">Peer top 25%</th>
            <th className="py-1.5 pr-3 font-medium text-right">× median</th>
            <th className="py-1.5 pr-3 font-medium text-right">Rank</th>
            <th className="py-1.5 font-medium text-right">Percentile</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => (
            <tr key={m.metric} className="border-b border-border/50">
              <td className="py-1.5 pr-3 text-foreground">{m.label || m.metric}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-foreground">{fmtUnit(m.value, m.unit, currency)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground">{fmtUnit(m.peerMedian, m.unit, currency)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground">{fmtUnit(m.peerTopQuartile, m.unit, currency)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground">{fmtRatio(m.multipleOfMedian)}</td>
              <td className="py-1.5 pr-3 text-right font-mono text-muted-foreground">
                {m.rank != null ? `${m.rank} / ${m.peersWithData + 1}` : '—'}
              </td>
              <td className="py-1.5 text-right"><PercentileBadge value={m.percentile} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PeerCohortCard({ cohort, currency }) {
  const o = cohort.outcomes || {};
  return (
    <div className="bg-background border border-border rounded-lg p-4 space-y-3">
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-foreground">{cohort.label || cohort.kind}</p>
          <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px]">{cohort.peerCount} peers</span>
        </div>
        {cohort.criteria && <p className="text-xs text-muted-foreground mt-0.5">{cohort.criteria}</p>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        <Stat label="Median gross" value={fmtMoney(o.medianGross, currency)} hint={`${o.filmsWithGross ?? 0} with gross`} />
        <Stat label="Top-quartile gross" value={fmtMoney(o.topQuartileGross, currency)} />
        <Stat label="Median return" value={fmtRatio(o.medianReturnOnBudget)} />
        <Stat label="Hit rate" value={o.hitRate != null ? `${o.hitRate}%` : '—'} hint={`${o.hits ?? 0} hits of ${o.classified ?? 0} classified`} />
        <Stat label="Peers" value={cohort.peerCount} />
      </div>

      <MetricTable metrics={cohort.metrics} currency={currency} />

      {Array.isArray(cohort.closestPeers) && cohort.closestPeers.length > 0 && (
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">Closest comparable films</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground text-left border-b border-border">
                  <th className="py-1.5 pr-3 font-medium">Film</th>
                  <th className="py-1.5 pr-3 font-medium">Released</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Budget</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Worldwide</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Return</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Rating</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Video views</th>
                  <th className="py-1.5 pr-3 font-medium">Verdict</th>
                  <th className="py-1.5 font-medium text-right">Outgrossed?</th>
                </tr>
              </thead>
              <tbody>
                {cohort.closestPeers.map((f, i) => (
                  <tr key={`${f.title}-${i}`} className="border-b border-border/50">
                    <td className="py-1.5 pr-3 text-foreground">{f.title}{f.language ? <span className="text-muted-foreground"> · {f.language}</span> : null}</td>
                    <td className="py-1.5 pr-3 text-muted-foreground">{fmtDate(f.releaseDate)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{fmtMoney(f.budget, currency)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{fmtMoney(f.worldwideGross, currency)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{fmtRatio(f.returnOnBudget)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{f.audienceRating != null ? f.audienceRating.toFixed(1) : '—'}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{fmtCount(f.totalVideoViews)}</td>
                    <td className="py-1.5 pr-3 text-muted-foreground capitalize">{f.verdict || '—'}</td>
                    <td className="py-1.5 text-right">
                      {f.outgrossedByThisMovie == null ? '—'
                        : f.outgrossedByThisMovie
                          ? <span className="text-emerald-400">Yes</span>
                          : <span className="text-red-400">No</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- searchable movie picker ----------

function MoviePicker({ movies, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? movies.filter((m) => (m.name || '').toLowerCase().includes(q)) : movies;
    return [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [movies, query]);

  const selected = movies.find((m) => m.id === value);

  return (
    <div className="relative w-full md:w-80" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg border border-border bg-background text-foreground hover:bg-accent/20"
      >
        <Film className="w-4 h-4 text-muted-foreground shrink-0" />
        <span className={`flex-1 text-left truncate ${selected ? '' : 'text-muted-foreground'}`}>
          {selected ? selected.name : 'Choose a movie…'}
        </span>
        <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full bg-card border border-border rounded-lg shadow-lg overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search movies…"
              className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="max-h-72 overflow-y-auto">
            {filtered.length === 0 && (
              <p className="px-3 py-3 text-xs text-muted-foreground">No movies match “{query}”.</p>
            )}
            {filtered.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => { onChange(m.id); setOpen(false); setQuery(''); }}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-accent/30"
              >
                <span className="flex-1 truncate text-foreground">{m.name}</span>
                {m.id === value && <Check className="w-4 h-4 text-primary" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- main view ----------

export default function RightsValuationReportView({ primaryEntity, movieEntities = [] }) {
  // Default to the header's primary entity when it's a movie; the user can pick any other.
  const defaultMovieId = primaryEntity?.entityType === 'movie' ? primaryEntity.id : null;
  const [movieId, setMovieId] = useState(defaultMovieId);
  const [currency, setCurrency] = useState('INR');
  const [lookbackYears, setLookbackYears] = useState(8);
  // The params of the last "Generate" click; the query only runs for submitted params.
  const [submitted, setSubmitted] = useState(null);

  // Follow the header selection when the user hasn't picked a movie themselves yet.
  useEffect(() => {
    setMovieId((current) => current ?? defaultMovieId);
  }, [defaultMovieId]);

  const selectedMovie = movieEntities.find((m) => m.id === movieId)
    || (primaryEntity?.id === movieId ? primaryEntity : null);

  const {
    data: envelope,
    isFetching: loading,
    error,
  } = useQuery({
    queryKey: ['rights-valuation-report', submitted?.movieId, submitted?.currency, submitted?.lookbackYears],
    queryFn: async () => unwrapEntitlement(await rightsValuationService.getReport(submitted.movieId, {
      currency: submitted.currency,
      lookbackYears: submitted.lookbackYears,
    })),
    enabled: !!submitted?.movieId,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const generate = useCallback(() => {
    if (!movieId) return;
    setSubmitted({ movieId, currency, lookbackYears });
  }, [movieId, currency, lookbackYears]);

  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState(null);

  const downloadPdf = useCallback(async () => {
    if (!movieId) return;
    setPdfLoading(true);
    setPdfError(null);
    try {
      const blob = await rightsValuationService.getReportPdf(movieId, { currency, lookbackYears });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setPdfError(errorMessage(err));
    } finally {
      setPdfLoading(false);
    }
  }, [movieId, currency, lookbackYears]);

  const report = envelope?.entitled ? envelope.data : null;
  const locked = envelope && !envelope.entitled;
  const cur = report?.currency || submitted?.currency || currency;
  const movie = report?.movie;
  const reach = report?.socialReach;
  const paramsChanged = submitted && (
    submitted.movieId !== movieId || submitted.currency !== currency || submitted.lookbackYears !== lookbackYears
  );

  return (
    <GatedFeature featureKey={FEATURE_KEYS.INTELLIGENCE_REPORT} featureName="Rights Valuation Report">
      <div className="h-full overflow-y-auto bg-background">
        <div className="p-6 space-y-4">
          {/* Header */}
          <div className="flex items-center gap-3">
            <Scale className="w-7 h-7 text-primary" />
            <div>
              <h2 className="text-2xl font-bold text-foreground">Rights Valuation Report</h2>
              <p className="text-sm text-muted-foreground">
                How a movie performed against comparable films, for OTT and satellite rights negotiations
              </p>
            </div>
          </div>

          {/* Controls */}
          <div className="bg-card border border-border rounded-xl p-4 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Movie</p>
              <MoviePicker movies={movieEntities} value={movieId} onChange={setMovieId} />
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Currency</p>
              <div className="flex rounded-lg border border-border overflow-hidden">
                {CURRENCIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCurrency(c)}
                    className={`px-3 py-2 text-sm ${currency === c ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent/20'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Lookback</p>
              <select
                value={lookbackYears}
                onChange={(e) => setLookbackYears(Number(e.target.value))}
                className="px-3 py-2 text-sm rounded-lg border border-border bg-background text-foreground"
              >
                {LOOKBACK_OPTIONS.map((y) => <option key={y} value={y}>{y} years</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={generate}
                disabled={loading || !movieId}
                className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {loading ? 'Generating…' : 'Generate Report'}
              </button>
              <button
                onClick={downloadPdf}
                disabled={pdfLoading || !movieId}
                className="px-4 py-2 text-sm rounded-lg border border-border text-foreground hover:bg-accent/20 disabled:opacity-50 flex items-center gap-1.5"
                title="Buyer-facing PDF (omits negotiation watchouts and data limitations)"
              >
                {pdfLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                {pdfLoading ? 'Preparing…' : 'Download PDF'}
              </button>
            </div>
          </div>

          {movieEntities.length === 0 && (
            <p className="text-xs text-muted-foreground">
              You aren't tracking any movies yet. Add one under <span className="font-semibold">Manage Entities</span> first.
            </p>
          )}
          {pdfError && <p className="text-xs text-red-400">{pdfError}</p>}
          {paramsChanged && !loading && (
            <p className="text-xs text-amber-400">Selection changed — click Generate Report to refresh.</p>
          )}

          {/* Empty state */}
          {!submitted && (
            <div className="flex flex-col items-center justify-center text-center py-20 gap-3">
              <Scale className="w-10 h-10 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                {selectedMovie ? `Ready to value ${selectedMovie.name}` : 'Choose a movie to value'}
              </p>
              <p className="text-xs text-muted-foreground max-w-md">
                Pick a movie, then click <span className="font-semibold">Generate Report</span> to view it here, or{' '}
                <span className="font-semibold">Download PDF</span> for the buyer-facing version.
              </p>
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center py-20 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin mr-2" /> Comparing against peer films…
            </div>
          )}

          {error && !loading && (
            <div className="bg-card border border-border rounded-xl p-6 text-center">
              <AlertTriangle className="w-8 h-8 text-red-400 mx-auto mb-2" />
              <p className="text-sm text-foreground">{errorMessage(error)}</p>
            </div>
          )}

          {locked && !loading && (
            <div className="bg-card border border-border rounded-xl p-6 text-center">
              <Lock className="w-8 h-8 text-amber-400 mx-auto mb-2" />
              <p className="text-sm text-foreground">
                The rights valuation report requires the {envelope.requiredTier || 'upgraded'} plan.
              </p>
            </div>
          )}

          {report && !loading && (
            <div className="space-y-4">
              {/* Movie profile */}
              <div className="bg-card border border-border rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-lg font-semibold text-foreground">{movie?.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[movie?.language, movie?.genre, movie?.cbfcRating, movie?.runtimeMinutes ? `${movie.runtimeMinutes} min` : null]
                        .filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${movie?.releaseStatus === 'UPCOMING' ? 'bg-amber-500/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                      {movie?.releaseStatus || '—'}
                      {movie?.daysToRelease != null ? ` · ${movie.daysToRelease} days to release` : ''}
                    </span>
                    {report.generatedAt && <p className="text-[10px] text-muted-foreground mt-1">Generated {fmtDate(report.generatedAt)}</p>}
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
                  <Stat label="Release date" value={fmtDate(movie?.releaseDate)} />
                  <Stat label="Budget" value={fmtMoney(movie?.budget, cur)} />
                  <Stat label="Worldwide gross" value={fmtMoney(movie?.worldwideGross, cur)} />
                  <Stat label="Return on budget" value={fmtRatio(movie?.returnOnBudget)} />
                  <Stat label="Audience rating" value={movie?.audienceRating != null ? `${movie.audienceRating.toFixed(1)}/10` : '—'} />
                  <Stat label="Screens" value={movie?.screens != null ? movie.screens.toLocaleString() : '—'} />
                  <Stat label="Video views" value={fmtCount(movie?.totalVideoViews)} hint="Trailer + teaser + first song" />
                  <Stat label="Trailer views" value={fmtCount(movie?.trailerViews)} />
                  <Stat label="Trailer comments" value={fmtCount(movie?.trailerComments)} />
                  <Stat label="Lead actor" value={movie?.leadActor} />
                  <Stat label="Director" value={movie?.director} />
                  <Stat label="Music" value={movie?.musicDirector} />
                </div>
                {(movie?.productionCompanies || movie?.releaseLanguages?.length) && (
                  <p className="text-xs text-muted-foreground">
                    {movie?.productionCompanies && <>Produced by {movie.productionCompanies}. </>}
                    {movie?.releaseLanguages?.length > 0 && <>Released in {movie.releaseLanguages.join(', ')}.</>}
                  </p>
                )}
                {report.currency === 'INR' && report.usdToInrRate && (
                  <p className="text-[10px] text-muted-foreground">
                    FX: ₹{report.usdToInrRate.toFixed(2)} / USD{report.exchangeRateDate ? ` as of ${fmtDate(report.exchangeRateDate)}` : ''}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Section icon={TrendingUp} title="Selling points" subtitle="Where the movie is in the top 40% of its peers" color="text-emerald-400">
                  <BulletList items={report.sellingPoints} />
                </Section>
                <Section icon={ShieldAlert} title="Negotiation watchouts" subtitle="Internal only — not in the buyer PDF" color="text-amber-400">
                  <BulletList items={report.negotiationWatchouts} />
                </Section>
              </div>

              <Section icon={Users} title="Peer cohorts" subtitle="Comparable films and where this movie ranks" color="text-primary">
                <div className="space-y-3 pt-3">
                  {(report.peerCohorts || []).length === 0
                    ? <p className="text-xs text-muted-foreground">No peer cohorts could be built.</p>
                    : report.peerCohorts.map((c) => <PeerCohortCard key={c.kind} cohort={c} currency={cur} />)}
                </div>
              </Section>

              {reach && (
                <Section icon={Radio} title="Social reach" subtitle={reach.comparisonBasis} color="text-sky-400">
                  <div className="space-y-3 pt-3">
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2">
                      <Stat label="Posts" value={fmtCount(reach.posts)} />
                      <Stat label="Views" value={fmtCount(reach.views)} hint="X + Instagram" />
                      <Stat label="Likes" value={fmtCount(reach.likes)} />
                      <Stat label="Comments" value={fmtCount(reach.comments)} />
                      <Stat label="Shares" value={fmtCount(reach.shares)} />
                      <Stat label="Engagement / post" value={reach.engagementPerPost != null ? reach.engagementPerPost.toFixed(1) : '—'} />
                      <Stat label="Positive share" value={reach.positiveShare != null ? `${reach.positiveShare.toFixed(1)}%` : '—'} />
                      <Stat label="Net sentiment" value={reach.netSentiment != null ? reach.netSentiment.toFixed(1) : '—'} hint="-100 to 100" />
                    </div>
                    {Array.isArray(reach.platforms) && reach.platforms.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {reach.platforms.map((p) => (
                          <span key={p.platform} className="px-2 py-1 rounded bg-background border border-border text-[11px] text-foreground">
                            <span className="capitalize font-medium">{p.platform}</span>
                            <span className="text-muted-foreground"> · {fmtCount(p.posts)} posts · {fmtCount(p.views)} views · {fmtCount(p.engagement)} eng.</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
                      Against {reach.trackedPeerCount} tracked movies in the same language
                    </p>
                    <MetricTable metrics={reach.peerComparison} currency={cur} />
                  </div>
                </Section>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Section icon={Info} title="Methodology" subtitle="Included in the buyer PDF" color="text-muted-foreground">
                  <BulletList items={report.methodologyNotes} color="text-muted-foreground" />
                </Section>
                <Section icon={AlertTriangle} title="Data limitations" subtitle="Internal only — not in the buyer PDF" color="text-amber-400">
                  <BulletList items={report.dataLimitations} color="text-muted-foreground" />
                </Section>
              </div>
            </div>
          )}
        </div>
      </div>
    </GatedFeature>
  );
}
