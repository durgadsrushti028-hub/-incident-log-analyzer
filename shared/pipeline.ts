import type {
  CompressionStats,
  ConceptGroup,
  GroundTruthCheck,
  LogSeverity,
  LogWindowOption,
  PatternCluster,
  PreprocessedSummary,
  PreprocessOptions,
  RootCauseHypothesis,
  SeverityCounts,
  StackTraceGroup,
  TimeBucket,
} from './types.ts';

interface ParsedEvent {
  lineNumber: number;
  timestampMs: number | null;
  timestampLabel: string | null;
  severity: LogSeverity;
  service: string | null;
  message: string;
  rawLine: string;
  stackLines: string[];
  format: 'plain' | 'json' | 'nginx';
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const WINDOW_DURATION_MS: Record<LogWindowOption, number | null> = {
  all: null,
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
};

const SEVERITY_WEIGHT: Record<LogSeverity, number> = {
  critical: 12,
  error: 7.5,
  warn: 3.4,
  info: 0.8,
  debug: 0.25,
};

const CHANGE_EVENT_REGEX =
  /\b(deploy(?:ed|ing|ment)?|rollout|release\s+v?\d|migration|schema|secret\s+rotat|cert(?:ificate)?\s+(?:reload|rotat|expir|loaded)|config(?:uration)?\s+(?:reload|updated|changed)|maxmemory|evict(?:ion|ing|ed)|oom[- ]?kill|out of memory|sigkill|sigterm|restarting|circuit\s+(?:open|breaker)|pool\s+exhausted|ttl\s+expir)\b/i;

const ROUTINE_NOISE_REGEX =
  /(\/healthz?|\/readyz?|\/livez?|\/metrics|\/ping|kube-probe|elb-healthchecker|\bheartbeat\s+ok\b|\bworker\s+heartbeat\b|\bhealth\s+check\s+(?:passed|ok)\b|\bcheckpoint\s+complete\b|\bprometheus\s+scrape\b|\bGET\s+\/api\/v\d\/(?:status|health)\b.*\b200\b|\bstatus=200\b.*\b(?:health|ready|ping)\b|\b200\s+OK\b.*\b(?:GET\s+\/health|\/ready|\/static\/|\/favicon)\b|\bTask\s+[a-z0-9._-]+\[.*\]\s+succeeded\b)/i;

const SEVERITY_ORDER: Record<LogSeverity, number> = {
  critical: 4,
  error: 3,
  warn: 2,
  info: 1,
  debug: 0,
};

/**
 * Estimates BPE token count for dense server logs & technical prose.
 * Calibrated empirically (~3.6–3.8 chars per token for timestamped logs with punctuation).
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const charEstimate = Math.ceil(trimmed.length / 3.7);
  const pieceMatches = trimmed.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g);
  const pieceEstimate = pieceMatches ? Math.ceil(pieceMatches.length * 0.78) : 0;
  return Math.max(1, Math.round((charEstimate + pieceEstimate) / 2));
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatTimestampShort(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function formatTimestampFull(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function normalizeSeverity(raw: string | number | undefined): LogSeverity | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') {
    if (raw >= 60) return 'critical';
    if (raw >= 50) return 'error';
    if (raw >= 40) return 'warn';
    if (raw >= 30) return 'info';
    return 'debug';
  }
  const lower = raw.trim().toLowerCase();
  if (['fatal', 'crit', 'critical', 'emerg', 'emergency', 'alert', 'panic'].includes(lower)) {
    return 'critical';
  }
  if (['err', 'error', 'severe', 'fail', 'failed', 'exception'].includes(lower)) {
    return 'error';
  }
  if (['warn', 'warning', 'notice'].includes(lower)) {
    return 'warn';
  }
  if (['info', 'information'].includes(lower)) {
    return 'info';
  }
  if (['debug', 'trace', 'verbose'].includes(lower)) {
    return 'debug';
  }
  return null;
}

function inferSeverityFromText(text: string): LogSeverity {
  const bracketOrWord = text.match(
    /(?:^|[\s\[(|])(FATAL|CRITICAL|CRIT|EMERG|PANIC|ERROR|ERR|SEVERE|WARNING|WARN|INFO|DEBUG|TRACE)(?:[\s\]):|=]|$)/i,
  );
  if (bracketOrWord) {
    const mapped = normalizeSeverity(bracketOrWord[1]);
    if (mapped) return mapped;
  }

  if (/\b(oom[- ]?kill|out of memory|panic:|segfault|fatal|no live upstreams|pool exhausted)\b/i.test(text)) {
    return 'critical';
  }
  if (
    /\b(traceback|exception|attributeerror|keyerror|typeerror|valueerror|runtimeerror|operationalerror|timeoutexpired|connection refused|prematurely closed|certificate has expired|x509:|500|502|503|504)\b/i.test(
      text,
    )
  ) {
    return 'error';
  }
  if (/\b(retry(?:ing)?|slow query|evict(?:ing|ed)|high latency|degraded|backoff|429|499|401|403|warn)\b/i.test(text)) {
    return 'warn';
  }
  return 'info';
}

function parseTimestampToMs(raw: string): { ms: number; label: string } | null {
  // ISO-8601 or YYYY-MM-DD HH:MM:SS(.sss)?(Z|+00:00)?
  const iso = raw.match(
    /^(\d{4})[-/](\d{2})[-/](\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:?\d{2})?/,
  );
  if (iso) {
    const frac = iso[7] ? Number(iso[7].slice(0, 3).padEnd(3, '0')) : 0;
    const tz = iso[8] ?? 'Z';
    const normalizedTz = tz !== 'Z' && !tz.includes(':') ? `${tz.slice(0, 3)}:${tz.slice(3)}` : tz;
    const str = `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}:${iso[6]}.${String(frac).padStart(3, '0')}${normalizedTz}`;
    const ms = Date.parse(str);
    if (!Number.isNaN(ms)) {
      return { ms, label: formatTimestampFull(ms) };
    }
  }

  // Nginx access log format: 02/Dec/2026:10:14:03 +0000
  const clf = raw.match(/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})(?:\s+([+-]\d{4}))?/);
  if (clf) {
    const month = MONTH_INDEX[clf[2].toLowerCase()];
    if (month !== undefined) {
      const tzRaw = clf[7] ?? '+0000';
      const tz = `${tzRaw.slice(0, 3)}:${tzRaw.slice(3)}`;
      const str = `${clf[3]}-${pad2(month + 1)}-${clf[1]}T${clf[4]}:${clf[5]}:${clf[6]}Z`;
      const base = Date.parse(str);
      if (!Number.isNaN(base)) {
        const sign = tz.startsWith('-') ? -1 : 1;
        const offH = Number(tz.slice(1, 3));
        const offM = Number(tz.slice(4, 6));
        const ms = base - sign * (offH * 60 + offM) * 60 * 1000;
        return { ms, label: formatTimestampFull(ms) };
      }
    }
  }

  // Syslog format: Dec  2 10:14:03
  const sys = raw.match(/^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (sys) {
    const month = MONTH_INDEX[sys[1].toLowerCase()];
    if (month !== undefined) {
      const year = new Date().getUTCFullYear();
      const ms = Date.UTC(year, month, Number(sys[2]), Number(sys[3]), Number(sys[4]), Number(sys[5]));
      return { ms, label: formatTimestampFull(ms) };
    }
  }

  return null;
}

function isStackStartLine(line: string): boolean {
  return (
    /^\s*Traceback \(most recent call last\):/.test(line) ||
    /^\s*goroutine \d+ \[.*\]:/.test(line) ||
    /^\s*Caused by:\s+/.test(line) ||
    /^\s*During handling of the above exception/.test(line) ||
    /^\s*The above exception was the direct cause/.test(line)
  );
}

function isStackContinuationLine(line: string): boolean {
  return (
    /^\s+File ".*", line \d+/.test(line) ||
    /^\s+at\s+\S+\s*\(.*:\d+(?::\d+)?\)/.test(line) ||
    /^\s+at\s+\S+:\d+:\d+/.test(line) ||
    /^\s+\.\.\.\s+\d+\s+more\b/.test(line) ||
    /^\s{2,}\S/.test(line) ||
    /^(?:[A-Za-z_][\w.]*(?:Error|Exception|Fault|Interrupt|Exit|Warning)):\s*.+/.test(line)
  );
}

function tryParseJsonLine(line: string, lineNumber: number): ParsedEvent | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const rawTs = parsed.timestamp ?? parsed.ts ?? parsed.time ?? parsed['@timestamp'];
    let timestampMs: number | null = null;
    let timestampLabel: string | null = null;
    if (typeof rawTs === 'string') {
      const hit = parseTimestampToMs(rawTs);
      if (hit) {
        timestampMs = hit.ms;
        timestampLabel = hit.label;
      }
    } else if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
      const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
      timestampMs = ms;
      timestampLabel = formatTimestampFull(ms);
    }

    const rawLevel = parsed.level ?? parsed.severity ?? parsed.lvl;
    const msgCandidate = parsed.msg ?? parsed.message ?? parsed.error ?? parsed.event ?? '';
    const baseMsg = typeof msgCandidate === 'string' ? msgCandidate : JSON.stringify(msgCandidate);

    const extraParts: string[] = [];
    const carryKeys = [
      'component',
      'method',
      'path',
      'route',
      'status',
      'status_code',
      'code',
      'err',
      'reason',
      'key',
      'cache_key',
      'duration_ms',
      'latency_ms',
      'pool_used',
      'pool_size',
      'retry',
      'release',
      'version',
    ];
    for (const k of carryKeys) {
      if (parsed[k] !== undefined && parsed[k] !== null && parsed[k] !== '') {
        extraParts.push(`${k}=${String(parsed[k])}`);
      }
    }

    const combinedMessage = [baseMsg, ...extraParts].filter(Boolean).join(' ').trim() || trimmed;
    const severity =
      normalizeSeverity(typeof rawLevel === 'string' || typeof rawLevel === 'number' ? rawLevel : undefined) ??
      inferSeverityFromText(combinedMessage);

    const svcRaw = parsed.service ?? parsed.svc ?? parsed.app ?? parsed.logger;
    const service = typeof svcRaw === 'string' && svcRaw.trim() ? svcRaw.trim() : null;

    const stackRaw = parsed.stack ?? parsed.traceback ?? parsed.stacktrace;
    const stackLines =
      typeof stackRaw === 'string' && stackRaw.trim()
        ? stackRaw
            .split(/\r?\n/)
            .map((s) => s.trimEnd())
            .filter(Boolean)
        : [];

    return {
      lineNumber,
      timestampMs,
      timestampLabel,
      severity,
      service,
      message: combinedMessage,
      rawLine: trimmed,
      stackLines,
      format: 'json',
    };
  } catch {
    return null;
  }
}

function tryParseNginxLine(line: string, lineNumber: number): ParsedEvent | null {
  // Nginx error log: 2026/12/02 10:14:03 [error] 412#412: *88421 message...
  const errMatch = line.match(
    /^(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2})\s+\[(debug|info|notice|warn|error|crit|alert|emerg)\]\s+\d+#\d+:\s*(?:\*\d+\s+)?(.*)$/i,
  );
  if (errMatch) {
    const ts = parseTimestampToMs(errMatch[1]);
    const severity = normalizeSeverity(errMatch[2]) ?? 'error';
    const message = errMatch[3]
      .replace(/,\s*client:\s*[^,]+/g, '')
      .replace(/,\s*server:\s*[^,]+/g, '')
      .replace(/,\s*host:\s*"[^"]*"/g, '')
      .replace(/,\s*referrer:\s*"[^"]*"/g, '')
      .trim();
    return {
      lineNumber,
      timestampMs: ts?.ms ?? null,
      timestampLabel: ts?.label ?? null,
      severity,
      service: 'nginx',
      message,
      rawLine: line,
      stackLines: [],
      format: 'nginx',
    };
  }

  // Nginx combined access log: 10.24.1.8 - - [02/Dec/2026:10:14:03 +0000] "POST /checkout HTTP/1.1" 502 552 "-" "..." upstream=...
  const accMatch = line.match(
    /^(\S+)\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+([^\s"]+)\s+HTTP\/[\d.]+"\s+(\d{3})\s+(\d+)(?:\s+"[^"]*"\s+"[^"]*")?(.*)$/,
  );
  if (accMatch) {
    const ts = parseTimestampToMs(accMatch[2]);
    const method = accMatch[3];
    const reqPath = accMatch[4].split('?')[0];
    const status = Number(accMatch[5]);
    const tail = accMatch[7].trim();
    const severity: LogSeverity = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    const message = `${method} ${reqPath} HTTP ${status}${tail ? ` ${tail}` : ''}`;
    return {
      lineNumber,
      timestampMs: ts?.ms ?? null,
      timestampLabel: ts?.label ?? null,
      severity,
      service: 'nginx',
      message,
      rawLine: line,
      stackLines: [],
      format: 'nginx',
    };
  }

  return null;
}

function parsePlainLine(line: string, lineNumber: number): ParsedEvent {
  let rest = line.trim();
  let timestampMs: number | null = null;
  let timestampLabel: string | null = null;

  const tsMatch = rest.match(
    /^(?:\[)?(\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?|[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})(?:\])?\s+/,
  );
  if (tsMatch) {
    const parsed = parseTimestampToMs(tsMatch[1]);
    if (parsed) {
      timestampMs = parsed.ms;
      timestampLabel = parsed.label;
      rest = rest.slice(tsMatch[0].length);
    }
  }

  // Strip leading severity token if present
  let severity: LogSeverity | null = null;
  const sevLead = rest.match(
    /^(?:\[)?(FATAL|CRITICAL|CRIT|EMERG|PANIC|ERROR|ERR|SEVERE|WARNING|WARN|NOTICE|INFO|DEBUG|TRACE)(?:\])?:?\s+/i,
  );
  if (sevLead) {
    severity = normalizeSeverity(sevLead[1]);
    rest = rest.slice(sevLead[0].length);
  }

  // Extract optional [service-name] or service=foo prefix
  let service: string | null = null;
  const svcBracket = rest.match(/^\[([a-zA-Z0-9._-]+)\]\s+/);
  if (svcBracket) {
    service = svcBracket[1];
    rest = rest.slice(svcBracket[0].length);
  } else {
    const svcKv = rest.match(/\b(?:service|svc|app)=([a-zA-Z0-9._-]+)/);
    if (svcKv) {
      service = svcKv[1];
    }
  }

  if (!severity) {
    severity = inferSeverityFromText(line);
  }

  return {
    lineNumber,
    timestampMs,
    timestampLabel,
    severity,
    service,
    message: rest.trim() || line.trim(),
    rawLine: line.trim(),
    stackLines: [],
    format: 'plain',
  };
}

function parseRawLogs(rawLog: string): { events: ParsedEvent[]; rawLines: number; nonEmptyLines: number; detectedFormat: CompressionStats['detectedFormat'] } {
  const lines = rawLog.replace(/\r\n/g, '\n').split('\n');
  const events: ParsedEvent[] = [];
  let nonEmptyLines = 0;
  let insideStack = false;
  const formatsSeen = new Set<'plain' | 'json' | 'nginx'>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      insideStack = false;
      continue;
    }
    nonEmptyLines++;
    const lineNumber = i + 1;

    if (isStackStartLine(line)) {
      if (events.length > 0 && events[events.length - 1].stackLines.length < 40) {
        events[events.length - 1].stackLines.push(line.trimEnd());
        if (SEVERITY_ORDER[events[events.length - 1].severity] < SEVERITY_ORDER.error) {
          events[events.length - 1].severity = 'error';
        }
      } else {
        events.push({
          lineNumber,
          timestampMs: events.length > 0 ? events[events.length - 1].timestampMs : null,
          timestampLabel: events.length > 0 ? events[events.length - 1].timestampLabel : null,
          severity: 'error',
          service: null,
          message: line.trim(),
          rawLine: line.trim(),
          stackLines: [line.trimEnd()],
          format: 'plain',
        });
      }
      insideStack = true;
      continue;
    }

    if (insideStack && isStackContinuationLine(line) && events.length > 0) {
      const target = events[events.length - 1];
      if (target.stackLines.length < 40) {
        target.stackLines.push(line.trimEnd());
      }
      // End Python traceback capture right after the terminal exception line (no leading indent)
      if (/^(?:[A-Za-z_][\w.]*(?:Error|Exception|Fault|Interrupt|Exit)):\s*.+/.test(line.trim()) && !/^\s/.test(line)) {
        insideStack = false;
      }
      continue;
    }

    insideStack = false;

    const jsonEvent = tryParseJsonLine(line, lineNumber);
    if (jsonEvent) {
      events.push(jsonEvent);
      formatsSeen.add('json');
      continue;
    }

    const nginxEvent = tryParseNginxLine(line, lineNumber);
    if (nginxEvent) {
      events.push(nginxEvent);
      formatsSeen.add('nginx');
      continue;
    }

    // Standalone stack continuation line following an error log (e.g. JS `    at foo (bar.js:12:4)`)
    if (/^\s+at\s+\S+:\d+/.test(line) && events.length > 0) {
      events[events.length - 1].stackLines.push(line.trimEnd());
      insideStack = true;
      continue;
    }

    const plainEvent = parsePlainLine(line, lineNumber);
    events.push(plainEvent);
    formatsSeen.add('plain');
  }

  let detectedFormat: CompressionStats['detectedFormat'] = 'plain';
  if (formatsSeen.size > 1) {
    detectedFormat = 'mixed';
  } else if (formatsSeen.has('json')) {
    detectedFormat = 'json';
  } else if (formatsSeen.has('nginx')) {
    detectedFormat = 'nginx';
  }

  return { events, rawLines: lines.length, nonEmptyLines, detectedFormat };
}

function normalizeTemplate(input: string, redactSensitive: boolean): { template: string; redactions: number } {
  let out = input;
  let redactions = 0;

  const replaceCounted = (pattern: RegExp, replacement: string, sensitive = false) => {
    out = out.replace(pattern, () => {
      if (sensitive) redactions++;
      return replacement;
    });
  };

  if (redactSensitive) {
    // JWT / Bearer tokens / API keys
    replaceCounted(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer <TOKEN>', true);
    replaceCounted(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, '<JWT>', true);
    replaceCounted(/\b(api[_-]?key|token|secret|password|passwd|auth)=([^\s,;]+)/gi, '$1=<REDACTED>', true);
    // Email addresses
    replaceCounted(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '<EMAIL>', true);
  }

  // UUIDs
  replaceCounted(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>', redactSensitive);

  // Key-value dynamic IDs (preserve schema/release/code/status keys)
  out = out.replace(
    /\b(req(?:uest)?_?id|trace_?id|span_?id|corr(?:elation)?_?id|tx_?id|txn_?id|order_?id|invoice_?id|user_?id|cust(?:omer)?_?id|session_?id|job_?id|task_?id|conn(?:ection)?_?id|client_?id|pid|tid|worker_?pid)=([^\s,;\]})"]+)/gi,
    '$1=<ID>',
  );

  // Prefixed dynamic tokens like req_8f2a91, inv_009412, ord-88214, ch_91a2b
  out = out.replace(/\b(req|trace|span|tx|txn|ord|order|inv|invoice|usr|user|sess|job|ch|pay|sub)[_-][a-zA-Z0-9]{4,}\b/gi, '$1_<ID>');

  // Celery task brackets e.g. task.name[abc-123]
  out = out.replace(/\[<UUID>\]|\[[0-9a-f-]{8,}\]/gi, '[<ID>]');

  // IPv4 with optional port
  replaceCounted(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{2,5})?\b/g, '<IP>', redactSensitive);

  // Ephemeral hex strings (8+ hex chars)
  out = out.replace(/\b0x[0-9a-f]{6,}\b/gi, '<HEX>');
  out = out.replace(/\b[0-9a-f]{12,}\b/gi, '<HEX>');

  // Dynamic numeric path segments (/orders/49281/pay -> /orders/<ID>/pay) while preserving /v1 /v2
  out = out.replace(/(\/[a-z_-]+)\/\d{2,}(?=\/|\s|$|\?)/gi, '$1/<ID>');

  // Worker/pod ordinal suffixes and varying queue/pool/temp counters
  out = out.replace(/([a-z]+-[a-z]+)-[a-z0-9]{5,10}-[a-z0-9]{5}\b/g, '$1-<POD>');
  out = out.replace(/\b(worker|pod|node|pool-conn)[-#]\d+\b/gi, '$1-<N>');
  out = out.replace(/\b(active|overflow)=(\d+)\/(\d+)\b/gi, '$1=<N>/$3');
  out = out.replace(/\b(waiting|pending|attempt)=(\d+)(?:\/(\d+))?\b/gi, (_m, k: string, _v: string, denom?: string) =>
    denom ? `${k}=<N>/${denom}` : `${k}=<N>`,
  );
  out = out.replace(/\bKilled process \d+\b/gi, 'Killed process <PID>');
  out = out.replace(/(proxy_temp\/)\d+/g, '$1<N>');

  // High-cardinality durations (keep whole-second timeout hints like "30s" intact when exact, bucket fractional jitter)
  out = out.replace(/\b\d+\.\d{1,4}(ms|s)\b/g, (match, unit: string) => {
    const num = Number.parseFloat(match);
    if (unit === 's' && num >= 29 && num <= 31) return '~30s';
    if (unit === 's' && num >= 14 && num <= 16) return '~15s';
    return `<${unit.toUpperCase()}>`;
  });
  out = out.replace(/\b(latency_ms|duration_ms|elapsed_ms|backoff|upstream_response_time|request_time)=\d+(?:ms|s)?\b/gi, '$1=<N>');
  out = out.replace(/\b\d{3,5}ms\b/g, '<MS>');

  // Collapse quoted numeric serials or amounts while keeping field names
  out = out.replace(/\bamount=\d+(?:\.\d{2})?\b/gi, 'amount=<NUM>');
  out = out.replace(/\bbytes=\d+\b/gi, 'bytes=<N>');
  out = out.replace(/\bport\s+\d{4,5}\b/gi, 'port <PORT>');
  out = out.replace(/:\s*\*\d+\s+/g, ': *<CONN> ');

  // Collapse multiple whitespace
  out = out.replace(/\s+/g, ' ').trim();

  // Keep template reasonably bounded to guard against single 20KB dump lines inflating prompt tokens
  if (out.length > 260) {
    out = `${out.slice(0, 257)}...`;
  }

  return { template: out, redactions };
}

function normalizeStackFrame(frame: string, redactSensitive: boolean): string {
  let clean = frame.replace(/\s+$/, '');
  clean = clean.replace(/\b0x[0-9a-f]+\b/gi, '<ADDR>');
  clean = clean.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>');
  if (redactSensitive) {
    clean = clean.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '<EMAIL>');
    clean = clean.replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer <TOKEN>');
  }
  return clean.length > 200 ? `${clean.slice(0, 197)}...` : clean;
}

function redactRawSample(sample: string, redactSensitive: boolean): string {
  let out = sample;
  if (redactSensitive) {
    out = out
      .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer <TOKEN>')
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, '<JWT>')
      .replace(/\b(api[_-]?key|token|secret|password|passwd|auth)=([^\s,;]+)/gi, '$1=<REDACTED>')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '<EMAIL>');
  }
  return out.length > 420 ? `${out.slice(0, 417)}...` : out;
}

function buildTimeBuckets(events: ParsedEvent[], desiredBuckets = 20): TimeBucket[] {
  const dated = events.filter((e) => e.timestampMs !== null) as Array<ParsedEvent & { timestampMs: number }>;
  if (dated.length === 0) return [];

  let minMs = dated[0].timestampMs;
  let maxMs = dated[0].timestampMs;
  for (const e of dated) {
    if (e.timestampMs < minMs) minMs = e.timestampMs;
    if (e.timestampMs > maxMs) maxMs = e.timestampMs;
  }

  const span = Math.max(1000, maxMs - minMs);
  const bucketCount = span < 15_000 ? Math.min(8, Math.max(1, Math.ceil(span / 1000))) : desiredBuckets;
  const step = span / bucketCount;

  const buckets: TimeBucket[] = Array.from({ length: bucketCount }, (_, idx) => {
    const startMs = Math.round(minMs + idx * step);
    return {
      label: formatTimestampShort(startMs),
      startIso: new Date(startMs).toISOString(),
      critical: 0,
      error: 0,
      warn: 0,
      info: 0,
      total: 0,
    };
  });

  for (const e of dated) {
    const rawIdx = Math.floor((e.timestampMs - minMs) / step);
    const idx = Math.min(bucketCount - 1, Math.max(0, rawIdx));
    const b = buckets[idx];
    if (e.severity === 'critical') b.critical++;
    else if (e.severity === 'error') b.error++;
    else if (e.severity === 'warn') b.warn++;
    else b.info++;
    b.total++;
  }

  return buckets;
}

export function preprocessLogs(rawLog: string, options: PreprocessOptions): PreprocessedSummary {
  const topN = Math.min(40, Math.max(3, Math.round(options.topN || 12)));
  const { events, rawLines, nonEmptyLines, detectedFormat } = parseRawLogs(rawLog);

  // Anchor relative time window to the latest timestamp found in the log input
  let latestMs: number | null = null;
  for (const e of events) {
    if (e.timestampMs !== null && (latestMs === null || e.timestampMs > latestMs)) {
      latestMs = e.timestampMs;
    }
  }

  const windowMs = WINDOW_DURATION_MS[options.window];
  const cutoffMs = latestMs !== null && windowMs !== null ? latestMs - windowMs : null;

  let windowExcluded = 0;
  const windowedEvents = events.filter((e) => {
    if (cutoffMs !== null && e.timestampMs !== null && e.timestampMs < cutoffMs) {
      windowExcluded++;
      return false;
    }
    return true;
  });

  let spanStartMs: number | null = null;
  let spanEndMs: number | null = null;
  const severityCounts: SeverityCounts = {
    critical: 0,
    error: 0,
    warn: 0,
    info: 0,
    debug: 0,
  };

  for (const e of windowedEvents) {
    severityCounts[e.severity]++;
    if (e.timestampMs !== null) {
      if (spanStartMs === null || e.timestampMs < spanStartMs) spanStartMs = e.timestampMs;
      if (spanEndMs === null || e.timestampMs > spanEndMs) spanEndMs = e.timestampMs;
    }
  }

  const timelineBuckets = buildTimeBuckets(windowedEvents, 22);

  let noiseDropped = 0;
  let redactionsApplied = 0;
  let stackTracesTotal = 0;

  interface ClusterAccum {
    key: string;
    severity: LogSeverity;
    template: string;
    count: number;
    firstMs: number | null;
    lastMs: number | null;
    firstSeen: string | null;
    lastSeen: string | null;
    firstLineNumber: number;
    sampleLine: string;
    services: Set<string>;
    hasStackTrace: boolean;
    isChangeEvent: boolean;
  }

  interface StackAccum {
    key: string;
    exceptionHeader: string;
    topFrame: string;
    frames: string[];
    count: number;
    firstMs: number | null;
    lastMs: number | null;
    firstSeen: string | null;
    lastSeen: string | null;
    clusterKeys: Set<string>;
  }

  const clusterMap = new Map<string, ClusterAccum>();
  const stackMap = new Map<string, StackAccum>();

  for (const e of windowedEvents) {
    const isChange = CHANGE_EVENT_REGEX.test(e.message);
    if (
      options.dropRoutineNoise &&
      !isChange &&
      (e.severity === 'info' || e.severity === 'debug') &&
      e.stackLines.length === 0 &&
      ROUTINE_NOISE_REGEX.test(e.rawLine)
    ) {
      noiseDropped++;
      continue;
    }

    const { template, redactions } = normalizeTemplate(e.message, options.redactSensitive);
    redactionsApplied += redactions;
    const key = `${e.severity}::${template}`;

    let acc = clusterMap.get(key);
    if (!acc) {
      acc = {
        key,
        severity: e.severity,
        template,
        count: 0,
        firstMs: e.timestampMs,
        lastMs: e.timestampMs,
        firstSeen: e.timestampLabel,
        lastSeen: e.timestampLabel,
        firstLineNumber: e.lineNumber,
        sampleLine: redactRawSample(e.rawLine, options.redactSensitive),
        services: new Set<string>(),
        hasStackTrace: false,
        isChangeEvent: isChange,
      };
      clusterMap.set(key, acc);
    }

    acc.count++;
    if (e.service) acc.services.add(e.service);
    if (isChange) acc.isChangeEvent = true;

    if (e.timestampMs !== null) {
      if (acc.firstMs === null || e.timestampMs < acc.firstMs) {
        acc.firstMs = e.timestampMs;
        acc.firstSeen = e.timestampLabel;
      }
      if (acc.lastMs === null || e.timestampMs > acc.lastMs) {
        acc.lastMs = e.timestampMs;
        acc.lastSeen = e.timestampLabel;
      }
    }

    if (e.stackLines.length > 0) {
      acc.hasStackTrace = true;
      stackTracesTotal++;
      const normalizedFrames = e.stackLines.map((f) => normalizeStackFrame(f, options.redactSensitive));
      const trimmedFrames = normalizedFrames.slice(0, 14);
      const lastLine = trimmedFrames[trimmedFrames.length - 1] ?? 'Exception';
      const exceptionHeader =
        trimmedFrames.find((l) => /^[A-Za-z_][\w.]*(?:Error|Exception|Panic|Fault):/.test(l.trim())) ?? lastLine;
      const topFrame =
        [...trimmedFrames]
          .reverse()
          .find((l) => /File "|^\s+at\s+|\.go:\d+/.test(l))
          ?.trim() ??
        trimmedFrames[0] ??
        '';
      const stackKey = trimmedFrames.join('\n');

      let st = stackMap.get(stackKey);
      if (!st) {
        st = {
          key: stackKey,
          exceptionHeader: exceptionHeader.trim(),
          topFrame,
          frames: trimmedFrames,
          count: 0,
          firstMs: e.timestampMs,
          lastMs: e.timestampMs,
          firstSeen: e.timestampLabel,
          lastSeen: e.timestampLabel,
          clusterKeys: new Set<string>(),
        };
        stackMap.set(stackKey, st);
      }
      st.count++;
      st.clusterKeys.add(key);
      if (e.timestampMs !== null) {
        if (st.firstMs === null || e.timestampMs < st.firstMs) {
          st.firstMs = e.timestampMs;
          st.firstSeen = e.timestampLabel;
        }
        if (st.lastMs === null || e.timestampMs > st.lastMs) {
          st.lastMs = e.timestampMs;
          st.lastSeen = e.timestampLabel;
        }
      }
    }
  }

  const keptEventDenominator = Math.max(1, windowedEvents.length - noiseDropped);
  const scored: Array<ClusterAccum & { relevanceScore: number }> = Array.from(clusterMap.values()).map((c) => {
    const base = SEVERITY_WEIGHT[c.severity];
    const freqFactor = 1 + Math.log2(c.count);
    const changeBoost = c.isChangeEvent ? 14 : 0;
    const stackBoost = c.hasStackTrace ? 4.5 : 0;
    const relevanceScore = Number((base * freqFactor + changeBoost + stackBoost).toFixed(2));
    return { ...c, relevanceScore };
  });

  scored.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    return a.firstLineNumber - b.firstLineNumber;
  });

  const topScored = scored.slice(0, topN);

  // Order the kept IDs chronologically by first appearance so the LLM reads causal onset cleanly
  const chronological = [...topScored].sort((a, b) => {
    if (a.firstMs !== null && b.firstMs !== null && a.firstMs !== b.firstMs) {
      return a.firstMs - b.firstMs;
    }
    return a.firstLineNumber - b.firstLineNumber;
  });

  const keyToId = new Map<string, string>();
  const patterns: PatternCluster[] = chronological.map((c, idx) => {
    const id = `P-${pad2(idx + 1)}`;
    keyToId.set(c.key, id);
    return {
      id,
      severity: c.severity,
      template: c.template,
      count: c.count,
      firstSeen: c.firstSeen,
      lastSeen: c.lastSeen,
      firstLineNumber: c.firstLineNumber,
      sampleLine: c.sampleLine,
      services: Array.from(c.services),
      hasStackTrace: c.hasStackTrace,
      isChangeEvent: c.isChangeEvent,
      relevanceScore: c.relevanceScore,
      sharePct: Number(((c.count / keptEventDenominator) * 100).toFixed(1)),
    };
  });

  const stackTraces: StackTraceGroup[] = Array.from(stackMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((s, idx) => ({
      id: `ST-${pad2(idx + 1)}`,
      exceptionHeader: s.exceptionHeader,
      topFrame: s.topFrame,
      frames: s.frames,
      count: s.count,
      firstSeen: s.firstSeen,
      lastSeen: s.lastSeen,
      linkedPatternIds: Array.from(s.clusterKeys)
        .map((k) => keyToId.get(k))
        .filter((v): v is string => Boolean(v)),
    }));

  const changeHighlights = patterns.filter((p) => p.isChangeEvent);
  const eventsCoveredByTopN = patterns.reduce((sum, p) => sum + p.count, 0);

  const detectedServices = Array.from(
    new Set(patterns.flatMap((p) => p.services).filter(Boolean)),
  );
  const effectiveService =
    options.service.trim() || detectedServices[0] || 'unspecified-service';

  const spanStart = spanStartMs !== null ? formatTimestampFull(spanStartMs) : null;
  const spanEnd = spanEndMs !== null ? formatTimestampFull(spanEndMs) : null;

  // Build dense, low-token structured digest passed to Gemini
  const digestLines: string[] = [
    `SERVICE: ${effectiveService}`,
    `WINDOW: ${options.window} | SPAN_UTC: ${spanStart ?? 'unknown'} .. ${spanEnd ?? 'unknown'}`,
    `COUNTS: lines=${rawLines} events=${windowedEvents.length} noise_dropped=${noiseDropped} unique_patterns=${clusterMap.size} kept=${patterns.length}`,
    `SEVERITY: crit=${severityCounts.critical} err=${severityCounts.error} warn=${severityCounts.warn} info=${severityCounts.info}`,
  ];

  if (changeHighlights.length > 0) {
    digestLines.push('NOTABLE_CHANGE_OR_THRESHOLD_EVENTS:');
    for (const ch of changeHighlights.slice(0, 6)) {
      const ts = ch.firstSeen ? ch.firstSeen.slice(11) : `L${ch.firstLineNumber}`;
      digestLines.push(`- [${ch.id}] ${ts} x${ch.count} ${ch.template}`);
    }
  }

  digestLines.push(`TOP_${patterns.length}_PATTERNS (ordered chronologically by first occurrence):`);
  for (const p of patterns) {
    const first = p.firstSeen ? p.firstSeen.slice(11) : `L${p.firstLineNumber}`;
    const last = p.lastSeen ? p.lastSeen.slice(11) : first;
    const range = first === last ? first : `${first}..${last}`;
    const stackFlag = p.hasStackTrace ? ' [has_trace]' : '';
    digestLines.push(`[${p.id}] ${p.severity.toUpperCase()} x${p.count} (${range})${stackFlag} ${p.template}`);
  }

  if (stackTraces.length > 0) {
    digestLines.push('UNIQUE_STACK_TRACES:');
    for (const st of stackTraces) {
      const links = st.linkedPatternIds.length > 0 ? ` patterns=${st.linkedPatternIds.join(',')}` : '';
      digestLines.push(`[${st.id}] x${st.count}${links} ${st.exceptionHeader}`);
      for (const frame of st.frames.slice(0, 10)) {
        digestLines.push(`  ${frame.trim()}`);
      }
    }
  }

  const condensedText = digestLines.join('\n');
  const rawChars = rawLog.length;
  const condensedChars = condensedText.length;
  const rawTokensEst = estimateTokens(rawLog);
  const condensedTokensEst = rawChars === 0 ? 0 : estimateTokens(condensedText);
  const tokenReductionPct =
    rawTokensEst > 0
      ? Number(Math.max(0, ((rawTokensEst - condensedTokensEst) / rawTokensEst) * 100).toFixed(1))
      : 0;

  return {
    service: effectiveService,
    window: options.window,
    topN,
    stats: {
      rawLines,
      nonEmptyLines,
      parsedEvents: events.length,
      eventsAfterWindow: windowedEvents.length,
      windowExcluded,
      noiseDropped,
      uniquePatternsTotal: clusterMap.size,
      patternsKept: patterns.length,
      eventsCoveredByTopN,
      stackTracesTotal,
      uniqueStackTraces: stackTraces.length,
      rawChars,
      condensedChars,
      rawTokensEst,
      condensedTokensEst,
      tokenReductionPct,
      spanStart,
      spanEnd,
      detectedFormat,
      redactionsApplied,
      severityCounts,
    },
    patterns,
    allPatternsCount: clusterMap.size,
    changeHighlights,
    stackTraces,
    timelineBuckets,
    condensedText,
  };
}

/**
 * Evaluates ranked model hypotheses against planted ground-truth concept groups.
 */
export function evaluateRootCauseMatch(
  conceptGroups: ConceptGroup[],
  minGroupsForMatch: number,
  hypotheses: RootCauseHypothesis[],
): GroundTruthCheck {
  const scoreHypothesis = (h: RootCauseHypothesis) => {
    const haystack = `${h.title} ${h.evidence} ${h.confidenceRationale}`.toLowerCase();
    const matched: string[] = [];
    const missed: string[] = [];
    for (const group of conceptGroups) {
      const hit = group.terms.some((term) => haystack.includes(term.toLowerCase()));
      if (hit) matched.push(group.label);
      else missed.push(group.label);
    }
    return { matched, missed };
  };

  const sorted = [...hypotheses].sort((a, b) => a.rank - b.rank);
  if (sorted.length === 0) {
    return {
      verdict: 'missed',
      matchedRank: null,
      matchedConcepts: [],
      missedConcepts: conceptGroups.map((g) => g.label),
      requiredConcepts: minGroupsForMatch,
    };
  }

  const first = scoreHypothesis(sorted[0]);
  if (first.matched.length >= minGroupsForMatch) {
    return {
      verdict: 'matched_top1',
      matchedRank: sorted[0].rank || 1,
      matchedConcepts: first.matched,
      missedConcepts: first.missed,
      requiredConcepts: minGroupsForMatch,
    };
  }

  for (let i = 1; i < Math.min(3, sorted.length); i++) {
    const check = scoreHypothesis(sorted[i]);
    if (check.matched.length >= minGroupsForMatch) {
      return {
        verdict: 'matched_top3',
        matchedRank: sorted[i].rank || i + 1,
        matchedConcepts: check.matched,
        missedConcepts: check.missed,
        requiredConcepts: minGroupsForMatch,
      };
    }
  }

  return {
    verdict: 'missed',
    matchedRank: null,
    matchedConcepts: first.matched,
    missedConcepts: first.missed,
    requiredConcepts: minGroupsForMatch,
  };
}
