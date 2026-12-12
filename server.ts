import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { evaluateRootCauseMatch, preprocessLogs } from './shared/pipeline.ts';
import { getSampleIncidentById, getSampleIncidentMetas } from './shared/samples.ts';
import { MAX_LOG_CHARS, type LogWindowOption, type PreprocessOptions } from './shared/types.ts';
import { AnalysisApiError, analyzeIncidentWithGemini } from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const ALLOWED_WINDOWS = new Set<LogWindowOption>(['all', '15m', '1h', '6h', '24h']);

function parsePreprocessPayload(body: unknown): { rawLog: string; options: PreprocessOptions } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }
  const record = body as Record<string, unknown>;
  if (typeof record.rawLog !== 'string') {
    return { error: 'rawLog must be a string.' };
  }
  const rawLog = record.rawLog;
  if (!rawLog.trim()) {
    return { error: 'Please paste or upload at least one log line before analyzing.' };
  }
  if (rawLog.length > MAX_LOG_CHARS) {
    return { error: `Log payload exceeds the ${(MAX_LOG_CHARS / 1_000_000).toFixed(1)} MB limit.` };
  }

  const rawOpts =
    record.options && typeof record.options === 'object' && !Array.isArray(record.options)
      ? (record.options as Record<string, unknown>)
      : record;

  const serviceRaw = typeof rawOpts.service === 'string' ? rawOpts.service.trim() : '';
  const service = serviceRaw.replace(/[\r\n\t<>]/g, '').slice(0, 80);

  const windowCandidate = typeof rawOpts.window === 'string' ? (rawOpts.window as LogWindowOption) : 'all';
  const window: LogWindowOption = ALLOWED_WINDOWS.has(windowCandidate) ? windowCandidate : 'all';

  const topNRaw = typeof rawOpts.topN === 'number' && Number.isFinite(rawOpts.topN) ? rawOpts.topN : 12;
  const topN = Math.min(40, Math.max(3, Math.round(topNRaw)));

  const dropRoutineNoise = typeof rawOpts.dropRoutineNoise === 'boolean' ? rawOpts.dropRoutineNoise : true;
  const redactSensitive = typeof rawOpts.redactSensitive === 'boolean' ? rawOpts.redactSensitive : true;

  return {
    rawLog,
    options: { service, window, topN, dropRoutineNoise, redactSensitive },
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/samples', (_req, res) => {
    res.json({ samples: getSampleIncidentMetas() });
  });

  app.get('/api/samples/:id', (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.slice(0, 64) : '';
    const found = getSampleIncidentById(id);
    if (!found) {
      res.status(404).json({ error: 'Sample incident not found.' });
      return;
    }
    res.json({ sample: found });
  });

  app.post('/api/preprocess', (req, res) => {
    const parsed = parsePreprocessPayload(req.body);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const preprocessed = preprocessLogs(parsed.rawLog, parsed.options);
    res.json({ preprocessed });
  });

  app.post('/api/analyze', async (req, res) => {
    const parsed = parsePreprocessPayload(req.body);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const started = Date.now();
    const preprocessed = preprocessLogs(parsed.rawLog, parsed.options);
    if (preprocessed.patterns.length === 0) {
      res.status(400).json({
        error: 'No log patterns remained after applying the selected time window and noise filter. Try expanding the window or turning off noise filtering.',
      });
      return;
    }

    try {
      const { analysis, modelUsage } = await analyzeIncidentWithGemini(preprocessed);
      res.json({
        preprocessed,
        analysis,
        modelUsage,
        durationMs: Date.now() - started,
        analyzedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (err instanceof AnalysisApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('Unexpected error during /api/analyze');
      res.status(500).json({ error: 'Unexpected error while analyzing incident logs.' });
    }
  });

  app.post('/api/benchmark/run-one', async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
    const sampleId = typeof body.sampleId === 'string' ? body.sampleId.slice(0, 64) : '';
    const sample = getSampleIncidentById(sampleId);
    if (!sample) {
      res.status(404).json({ error: 'Unknown benchmark incident ID.' });
      return;
    }

    const topNRaw = typeof body.topN === 'number' && Number.isFinite(body.topN) ? body.topN : 12;
    const topN = Math.min(40, Math.max(3, Math.round(topNRaw)));
    const dropRoutineNoise = typeof body.dropRoutineNoise === 'boolean' ? body.dropRoutineNoise : true;

    const started = Date.now();
    const preprocessed = preprocessLogs(sample.rawLog, {
      service: sample.service,
      window: sample.defaultWindow,
      topN,
      dropRoutineNoise,
      redactSensitive: true,
    });

    try {
      const { analysis, modelUsage } = await analyzeIncidentWithGemini(preprocessed);
      const check = evaluateRootCauseMatch(
        sample.conceptGroups,
        sample.minGroupsForMatch,
        analysis.rootCauses,
      );
      const top = analysis.rootCauses[0];

      res.json({
        result: {
          sampleId: sample.id,
          title: sample.title,
          service: sample.service,
          stack: sample.stack,
          plantedRootCause: sample.plantedRootCause,
          predictedTopCause: top?.title ?? 'No hypothesis returned',
          predictedConfidence: top?.confidence ?? 'low',
          verdict: check.verdict,
          matchedRank: check.matchedRank,
          matchedConcepts: check.matchedConcepts,
          missedConcepts: check.missedConcepts,
          rawLines: preprocessed.stats.rawLines,
          rawTokensEst: preprocessed.stats.rawTokensEst,
          condensedTokensEst: preprocessed.stats.condensedTokensEst,
          promptTokensActual: modelUsage.promptTokenCount,
          tokenReductionPct: preprocessed.stats.tokenReductionPct,
          uniquePatternsTotal: preprocessed.stats.uniquePatternsTotal,
          patternsKept: preprocessed.stats.patternsKept,
          durationMs: Date.now() - started,
          evaluatedAt: new Date().toISOString(),
        },
        analysisResponse: {
          preprocessed,
          analysis,
          modelUsage,
          durationMs: Date.now() - started,
          analyzedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof AnalysisApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('Unexpected error during /api/benchmark/run-one');
      res.status(500).json({ error: 'Unexpected error while running benchmark case.' });
    }
  });

  // Catch invalid JSON payloads gracefully
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Log payload is too large. Keep uploads under 1.5 MB.' });
      return;
    }
    next(err);
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    const indexHtml = path.resolve(distDir, 'index.html');
    app.get('/{*splat}', (_req, res) => {
      if (indexHtml.startsWith(distDir + path.sep) && fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tracefold server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
