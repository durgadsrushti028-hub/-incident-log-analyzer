import { preprocessLogs } from './pipeline.ts';
import type { SampleIncidentFull, SampleIncidentMeta } from './types.ts';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function fmtUtc(baseMs: number, offsetSec: number): string {
  const d = new Date(baseMs + offsetSec * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function fmtIso(baseMs: number, offsetSec: number, msPart = 120): string {
  const d = new Date(baseMs + offsetSec * 1000 + msPart);
  return d.toISOString();
}

function fmtNginxErr(baseMs: number, offsetSec: number): string {
  const d = new Date(baseMs + offsetSec * 1000);
  return `${d.getUTCFullYear()}/${pad2(d.getUTCMonth() + 1)}/${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function fmtNginxClf(baseMs: number, offsetSec: number): string {
  const d = new Date(baseMs + offsetSec * 1000);
  return `${pad2(d.getUTCDate())}/Dec/${d.getUTCFullYear()}:${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} +0000`;
}

function fakeHex(seed: number, len: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  let x = (seed * 2654435761) >>> 0;
  for (let i = 0; i < len; i++) {
    x = ((x ^ (x << 13)) ^ (x >>> 17)) >>> 0;
    x = (x * 1597334677) >>> 0;
    out += chars[x & 15];
  }
  return out;
}

function fakeUuid(seed: number): string {
  const h = fakeHex(seed, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function buildPaymentsDbPoolLog(): string {
  const base = Date.UTC(2026, 11, 2, 10, 10, 0);
  const lines: string[] = [];

  // Baseline traffic and release deploy
  for (let i = 0; i < 42; i++) {
    const s = i * 4;
    lines.push(`${fmtUtc(base, s)} INFO [payments-api] GET /healthz 200 OK duration_ms=${4 + (i % 6)} req_id=req_${fakeHex(i + 1, 8)}`);
    if (i % 3 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} INFO [payments-api] POST /api/v2/charge 200 OK duration_ms=${64 + (i % 29)} user_id=usr_${fakeHex(i + 20, 6)} trace_id=${fakeUuid(i + 10)}`,
      );
    }
    if (i === 18) {
      lines.push(
        `${fmtUtc(base, s + 2)} INFO [payments-api] deployed release v2.18.4 commit=9e4b12a78f (pool_size=20 max_overflow=10 statement_timeout=30s)`,
      );
    }
    if (i === 28) {
      lines.push(
        `${fmtUtc(base, s + 2)} WARN [payments-api] slow query on table ledger_entries duration_ms=4820 sql="SELECT * FROM ledger_entries WHERE account_id = $1 FOR UPDATE" tx_id=tx_${fakeHex(i + 50, 8)}`,
      );
    }
    if (i === 35) {
      lines.push(
        `${fmtUtc(base, s + 3)} WARN [payments-api] slow query on table ledger_entries duration_ms=9410 sql="SELECT * FROM ledger_entries WHERE account_id = $1 FOR UPDATE" tx_id=tx_${fakeHex(i + 99, 8)}`,
      );
    }
  }

  // Connection pool climbing
  for (let i = 0; i < 24; i++) {
    const s = 180 + i * 2;
    const active = Math.min(20, 14 + Math.floor(i / 4));
    const overflow = Math.min(10, Math.max(0, i - 10));
    lines.push(
      `${fmtUtc(base, s)} WARN [payments-api] db pool saturation active=${active}/20 overflow=${overflow}/10 waiting=${Math.max(0, i - 14)} host=10.42.8.14:5432`,
    );
    if (i % 4 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} WARN [payments-api] transaction left idle in transaction state after ledger_audit hook release=v2.18.4 conn_id=conn_${fakeHex(i + 200, 6)}`,
      );
    }
  }

  // First DB timeouts at 10:14:03 (matching assignment diagram)
  for (let i = 0; i < 62; i++) {
    const s = 243 + i * 3;
    const req = `req_${fakeHex(i + 400, 8)}`;
    const tx = `tx_${fakeHex(i + 600, 8)}`;
    const email = `buyer${i}@example-shop.test`;
    const jitter = `30.${String((i * 7) % 19).padStart(2, '0')}s`;
    lines.push(
      `${fmtUtc(base, s)} ERROR [payments-api] db timeout after ${jitter}: QueuePool limit of size 20 overflow 10 reached, connection timed out req_id=${req} tx_id=${tx} customer=${email}`,
    );

    if (i >= 2 && i % 2 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} WARN [payments-api] retry 3 of 3 payments-api charge_service backoff=${800 + (i % 200)}ms req_id=${req} trace_id=${fakeUuid(i + 500)}`,
      );
    }

    if (i >= 18) {
      lines.push(
        `${fmtUtc(base, s + 2)} ERROR [payments-api] checkout 500 response POST /api/v2/checkout amount=${19 + (i % 120)}.99 req_id=${req} user_id=usr_${fakeHex(i + 700, 6)}`,
      );
    }

    if (i % 8 === 0) {
      lines.push('Traceback (most recent call last):');
      lines.push('  File "/srv/payments/app.py", line 85, in charge');
      lines.push('    with db.session.begin() as conn:');
      lines.push('  File "/srv/payments/venv/lib/sqlalchemy/pool/impl.py", line 168, in _do_get');
      lines.push('    raise exc.TimeoutError(f"QueuePool limit of size 20 overflow 10 reached")');
      lines.push('sqlalchemy.exc.TimeoutError: QueuePool limit of size 20 overflow 10 reached, connection timed out, timeout 30.00');
    }

    if (i % 6 === 0) {
      lines.push(`${fmtUtc(base, s)} INFO [payments-api] GET /healthz 200 OK duration_ms=5 req_id=req_${fakeHex(i + 900, 8)}`);
    }
  }

  // Alert emission
  lines.push(
    `${fmtUtc(base, 438)} CRITICAL [payments-api] error budget burn rate exceeded: checkout 5xx ratio reached 68.4% over 5m window (db pool exhausted on 10.42.8.14:5432)`,
  );
  lines.push(
    `${fmtUtc(base, 444)} ERROR [payments-api] circuit breaker OPEN for dependency postgres-primary after 50 consecutive QueuePool timeouts`,
  );

  return lines.join('\n');
}

function buildNginxUpstream502Log(): string {
  const base = Date.UTC(2026, 11, 2, 14, 22, 0);
  const lines: string[] = [];

  for (let i = 0; i < 48; i++) {
    const s = i * 3;
    const ip = `198.51.100.${10 + (i % 80)}`;
    const path = i % 4 === 0 ? '/health' : `/api/orders/${40100 + i}`;
    lines.push(
      `${ip} - - [${fmtNginxClf(base, s)}] "GET ${path} HTTP/1.1" 200 ${1240 + (i % 400)} "-" "Mozilla/5.0" upstream_response_time=${18 + (i % 24)}ms`,
    );
  }

  lines.push(
    `${fmtNginxErr(base, 148)} [notice] 104#104: upstream orders-web received bulk CSV export burst on POST /api/orders/export`,
  );

  for (let i = 0; i < 18; i++) {
    const s = 152 + i * 3;
    const ip = `203.0.113.${12 + (i % 60)}`;
    const upstreamIp = `10.18.4.${21 + (i % 3)}:8000`;
    lines.push(
      `${fmtNginxErr(base, s)} [warn] 104#104: *${91000 + i} an upstream response is buffered to a temporary file /var/cache/nginx/proxy_temp/0000${i}, client: ${ip}, server: api.storefront.io, request: "POST /api/orders/export HTTP/1.1", upstream: "http://${upstreamIp}/api/orders/export"`,
    );
    if (i % 5 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} CRITICAL [orders-web] kernel: Out of memory: Killed process ${3100 + i} (gunicorn-worker) total-vm:2412084kB anon-rss:2048112kB oom_score_adj=200`,
      );
      lines.push(
        `${fmtUtc(base, s + 2)} ERROR [orders-web] gunicorn master detected worker-${(i % 4) + 1} terminated by SIGKILL (possible OOM kill during export serialization)`,
      );
    }
  }

  for (let i = 0; i < 66; i++) {
    const s = 210 + i * 2;
    const ip = `198.51.100.${100 + (i % 120)}`;
    const upstreamIp = `10.18.4.${21 + (i % 3)}:8000`;
    const conn = 92100 + i;

    if (i % 2 === 0) {
      lines.push(
        `${fmtNginxErr(base, s)} [error] 104#104: *${conn} upstream prematurely closed connection while reading response header from upstream, client: ${ip}, server: api.storefront.io, request: "POST /api/orders/export HTTP/1.1", upstream: "http://${upstreamIp}/api/orders/export", host: "api.storefront.io"`,
      );
    } else {
      lines.push(
        `${fmtNginxErr(base, s)} [error] 104#104: *${conn} connect() failed (111: Connection refused) while connecting to upstream, client: ${ip}, server: api.storefront.io, request: "GET /api/orders/${51200 + i} HTTP/1.1", upstream: "http://${upstreamIp}/api/orders/${51200 + i}", host: "api.storefront.io"`,
      );
    }

    lines.push(
      `${ip} - - [${fmtNginxClf(base, s)}] "GET /api/orders/${51200 + i} HTTP/1.1" 502 559 "-" "StorefrontWeb/4.2" upstream_response_time=0ms`,
    );

    if (i > 35 && i % 4 === 0) {
      lines.push(
        `${fmtNginxErr(base, s + 1)} [crit] 104#104: *${conn} no live upstreams while connecting to upstream, client: ${ip}, server: api.storefront.io, request: "GET /api/orders/${51200 + i} HTTP/1.1", upstream: "http://orders_web_pool/api/orders/${51200 + i}", host: "api.storefront.io"`,
      );
    }

    if (i % 9 === 0) {
      lines.push(
        `10.0.0.5 - - [${fmtNginxClf(base, s)}] "GET /health HTTP/1.1" 200 2 "-" "ELB-HealthChecker/2.0"`,
      );
    }
  }

  return lines.join('\n');
}

function buildPythonSchemaTracebackLog(): string {
  const base = Date.UTC(2026, 11, 2, 16, 4, 0);
  const lines: string[] = [];

  for (let i = 0; i < 36; i++) {
    const s = i * 5;
    lines.push(
      `${fmtUtc(base, s)} INFO [billing-worker] Task billing.generate_invoice[${fakeUuid(i + 11)}] succeeded in 0.${140 + (i % 90)}s: invoice_id=inv_${fakeHex(i + 30, 8)}`,
    );
    if (i % 5 === 0) {
      lines.push(`${fmtUtc(base, s + 2)} INFO [billing-worker] worker heartbeat ok active_tasks=4 queue_depth=12`);
    }
    if (i === 20) {
      lines.push(
        `${fmtUtc(base, s + 3)} INFO [billing-worker] schema migration 20261202_add_vat_v2 applied by producer invoices-api (legacy payloads omit nested tax_region object)`,
      );
    }
  }

  for (let i = 0; i < 40; i++) {
    const s = 185 + i * 4;
    const taskId = fakeUuid(i + 300);
    const invId = `inv_${fakeHex(i + 800, 8)}`;
    lines.push(
      `${fmtUtc(base, s)} ERROR [billing-worker] Task billing.generate_invoice[${taskId}] raised unexpected: AttributeError("'NoneType' object has no attribute 'get'") invoice_id=${invId} payload_version=v1_legacy`,
    );
    lines.push('Traceback (most recent call last):');
    lines.push('  File "/opt/billing/venv/lib/celery/app/trace.py", line 477, in trace_task');
    lines.push('    R = retval = fun(*args, **kwargs)');
    lines.push('  File "/opt/billing/tasks/invoices.py", line 63, in generate_invoice');
    lines.push('    vat = compute_vat(payload["subtotal_cents"], payload.get("tax_region"))');
    lines.push('  File "/opt/billing/domain/tax_calculator.py", line 142, in compute_vat');
    lines.push('    country_code = tax_region.get("country_code", "US")');
    lines.push("AttributeError: 'NoneType' object has no attribute 'get'");

    lines.push(
      `${fmtUtc(base, s + 1)} WARN [billing-worker] Retry in 30s for billing.generate_invoice[${taskId}] attempt=${(i % 5) + 1}/5 queue=billing_high`,
    );

    if (i % 8 === 0) {
      lines.push(
        `${fmtUtc(base, s + 2)} WARN [billing-worker] queue depth surging queue=billing_high pending=${180 + i * 38} consumers=8`,
      );
    }
    if (i === 32) {
      lines.push(
        `${fmtUtc(base, s + 3)} CRITICAL [billing-worker] dead-letter threshold breached: 1,420 invoice jobs blocked retrying AttributeError in tax_calculator.py line 142`,
      );
    }
    if (i % 6 === 0) {
      lines.push(`${fmtUtc(base, s + 2)} INFO [billing-worker] GET /metrics 200 OK duration_ms=7`);
    }
  }

  return lines.join('\n');
}

function buildRedisCacheStampedeLog(): string {
  const base = Date.UTC(2026, 11, 2, 8, 57, 0);
  const lines: string[] = [];

  for (let i = 0; i < 45; i++) {
    const s = i * 4;
    lines.push(
      JSON.stringify({
        timestamp: fmtIso(base, s, (i * 37) % 900),
        level: 'info',
        service: 'catalog-api',
        msg: 'health check passed',
        path: '/readyz',
        status: 200,
        duration_ms: 2 + (i % 3),
      }),
    );
    if (i % 3 === 0) {
      lines.push(
        JSON.stringify({
          timestamp: fmtIso(base, s + 1, 240),
          level: 'info',
          service: 'catalog-api',
          msg: 'cache hit for category listing',
          route: '/api/v1/categories/featured',
          status: 200,
          duration_ms: 9 + (i % 7),
          req_id: `req_${fakeHex(i + 5, 8)}`,
        }),
      );
    }
  }

  // Midnight/top-of-hour synchronized TTL expiry + Redis eviction
  lines.push(
    JSON.stringify({
      timestamp: fmtIso(base, 180, 12),
      level: 'warn',
      service: 'redis-primary',
      msg: 'synchronized ttl expiration batch detected: 14,200 hot catalog:* keys expired at 09:00:00Z with no jitter',
    }),
  );
  lines.push(
    JSON.stringify({
      timestamp: fmtIso(base, 182, 44),
      level: 'warn',
      service: 'redis-primary',
      msg: 'maxmemory limit reached (8.0GB/8.0GB); volatile-lru eviction active, evicted_keys_per_sec spike',
      code: 'OOM_EVICTION',
    }),
  );

  for (let i = 0; i < 58; i++) {
    const s = 183 + i * 2;
    const reqId = `req_${fakeHex(i + 1200, 8)}`;
    lines.push(
      JSON.stringify({
        timestamp: fmtIso(base, s, (i * 53) % 950),
        level: 'warn',
        service: 'catalog-api',
        msg: 'cache miss storm on hot key catalog:featured:homepage falling back to read-replica without singleflight lock',
        cache_key: 'catalog:featured:homepage',
        req_id: reqId,
      }),
    );
    if (i % 2 === 0) {
      lines.push(
        JSON.stringify({
          timestamp: fmtIso(base, s + 1, 310),
          level: 'error',
          service: 'catalog-api',
          msg: 'postgres read-replica query deadline exceeded (replica cpu_util=99% active_queries=412)',
          route: '/api/v1/categories/featured',
          code: 'QUERY_TIMEOUT',
          duration_ms: 15000 + (i % 120),
          req_id: reqId,
        }),
      );
    }
    if (i >= 10 && i % 2 === 1) {
      lines.push(
        JSON.stringify({
          timestamp: fmtIso(base, s + 1, 680),
          level: 'error',
          service: 'catalog-api',
          msg: 'request failed with HTTP 504 Gateway Timeout waiting on catalog query rebuild',
          route: '/api/v1/categories/featured',
          status: 504,
          duration_ms: 15020 + (i % 90),
          req_id: reqId,
        }),
      );
    }
    if (i % 10 === 0) {
      lines.push(
        JSON.stringify({
          timestamp: fmtIso(base, s, 90),
          level: 'warn',
          service: 'redis-primary',
          msg: 'maxmemory eviction dropping freshly populated catalog keys',
          reason: 'allkeys-lru pressure',
        }),
      );
    }
  }

  lines.push(
    JSON.stringify({
      timestamp: fmtIso(base, 304, 10),
      level: 'critical',
      service: 'catalog-api',
      msg: 'catalog p99 latency breached 15s SLA; cache hit ratio collapsed from 97.8% to 6.1%',
      status: 504,
    }),
  );

  return lines.join('\n');
}

function buildTlsCertRotationLog(): string {
  const base = Date.UTC(2026, 11, 2, 0, 0, 0);
  const lines: string[] = [];

  for (let i = 0; i < 34; i++) {
    const s = i * 4;
    lines.push(
      `${fmtUtc(base, s)} INFO [auth-service] GET /livez 200 OK duration_ms=3 req_id=req_${fakeHex(i + 77, 8)}`,
    );
    if (i % 4 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} INFO [auth-service] token verification succeeded issuer=token-signer.internal latency_ms=${11 + (i % 8)} trace_id=${fakeUuid(i + 44)}`,
      );
    }
  }

  lines.push(
    `${fmtUtc(base, 140)} INFO [auth-service] secret rotation watcher reloaded TLS bundle /etc/certs/token-signer.pem from vault secret/prod/mtls-signer (serial=4a91f02b8c31)`,
  );
  lines.push(
    `${fmtUtc(base, 141)} WARN [auth-service] loaded certificate CN=token-signer.internal notAfter="2026-12-01T23:59:59Z" is older than current clock`,
  );

  for (let i = 0; i < 58; i++) {
    const s = 142 + i * 2;
    const req = `req_${fakeHex(i + 2000, 8)}`;
    const peer = `10.90.3.${10 + (i % 15)}:8443`;
    lines.push(
      `${fmtUtc(base, s)} ERROR [auth-service] mTLS handshake failed calling ${peer} (token-signer.internal): remote error: tls: x509: certificate has expired or is not yet valid req_id=${req}`,
    );
    if (i % 2 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} WARN [auth-service] rejecting API session Bearer eyJhbGciOiJSUzI1NiJ9.payload${i}.sig${fakeHex(i, 10)} reason=signer_unreachable req_id=${req}`,
      );
    }
    if (i % 3 === 0) {
      lines.push(
        `${fmtUtc(base, s + 1)} ERROR [auth-service] POST /oauth/introspect returned HTTP 503 Service Unavailable upstream=token-signer.internal req_id=${req} trace_id=${fakeUuid(i + 800)}`,
      );
    }
    if (i % 9 === 0) {
      lines.push(`${fmtUtc(base, s)} INFO [auth-service] GET /livez 200 OK duration_ms=3 req_id=req_${fakeHex(i + 2500, 8)}`);
    }
  }

  lines.push(
    `${fmtUtc(base, 264)} CRITICAL [auth-service] 100% of token introspection handshakes failing after secret rotation of /etc/certs/token-signer.pem`,
  );

  return lines.join('\n');
}

interface SampleSeedDef {
  id: string;
  shortLabel: string;
  title: string;
  service: string;
  stack: string;
  defaultWindow: SampleIncidentMeta['defaultWindow'];
  summary: string;
  plantedRootCause: string;
  conceptGroups: SampleIncidentMeta['conceptGroups'];
  minGroupsForMatch: number;
  build: () => string;
}

const SAMPLE_DEFS: SampleSeedDef[] = [
  {
    id: 'payments-db-pool',
    shortLabel: 'Payments DB pool',
    title: 'Checkout 500s from exhausted PostgreSQL pool',
    service: 'payments-api',
    stack: 'Python · PostgreSQL',
    defaultWindow: '1h',
    summary: 'Slow FOR UPDATE ledger queries and idle transactions after release v2.18.4 saturate SQLAlchemy QueuePool (20+10).',
    plantedRootCause:
      'Release v2.18.4 introduced slow lock-holding ledger_entries queries and transactions left idle in transaction, exhausting the PostgreSQL QueuePool (size 20, overflow 10) and triggering 30s timeouts and checkout 500s.',
    conceptGroups: [
      { label: 'Connection pool exhaustion', terms: ['pool', 'queuepool', 'exhaust', 'saturat'] },
      { label: 'PostgreSQL / DB timeouts', terms: ['postgres', 'database', 'db timeout', 'timed out', 'timeout'] },
      { label: 'Release v2.18.4 regression', terms: ['2.18.4', 'deploy', 'release'] },
      { label: 'Slow query / idle transaction lock', terms: ['ledger', 'idle in transaction', 'for update', 'slow query', 'lock'] },
    ],
    minGroupsForMatch: 2,
    build: buildPaymentsDbPoolLog,
  },
  {
    id: 'nginx-upstream-502',
    shortLabel: 'Nginx 502 upstream',
    title: 'Edge 502 cascade from OOM-killed workers',
    service: 'edge-gateway',
    stack: 'Nginx · Gunicorn',
    defaultWindow: '1h',
    summary: 'Bulk CSV export requests trigger kernel OOM kills on Gunicorn workers, causing Nginx connection resets and 502 responses.',
    plantedRootCause:
      'Upstream orders-web Gunicorn workers were terminated by the Linux OOM killer (SIGKILL) during a bulk CSV export burst, causing Nginx premature connection closes, connection refused errors, and 502 Bad Gateway responses.',
    conceptGroups: [
      { label: 'OOM / memory exhaustion', terms: ['oom', 'out of memory', 'sigkill', 'memory'] },
      { label: 'Upstream Gunicorn worker crash', terms: ['gunicorn', 'orders-web', 'worker', 'upstream'] },
      { label: 'Bulk CSV export burst', terms: ['export', 'csv', 'buffer'] },
      { label: 'Nginx 502 / connection failure', terms: ['502', 'no live upstreams', 'connection refused', 'prematurely closed'] },
    ],
    minGroupsForMatch: 2,
    build: buildNginxUpstream502Log,
  },
  {
    id: 'python-schema-traceback',
    shortLabel: 'Python traceback',
    title: 'Celery retry storm after VAT schema migration',
    service: 'billing-worker',
    stack: 'Python · Celery',
    defaultWindow: '1h',
    summary: 'Legacy invoice payloads omit tax_region after migration 20261202_add_vat_v2, raising AttributeError in tax_calculator.py:142.',
    plantedRootCause:
      'After schema migration 20261202_add_vat_v2, legacy v1 invoice payloads omitted tax_region (passing None), causing an unhandled AttributeError in tax_calculator.py line 142 and a Celery retry backlog.',
    conceptGroups: [
      { label: 'Missing / null tax_region', terms: ['tax_region', 'nonetype', 'null', 'none', 'missing'] },
      { label: 'Unhandled AttributeError', terms: ['attributeerror', 'tax_calculator', 'compute_vat'] },
      { label: 'Schema migration mismatch', terms: ['migration', '20261202_add_vat_v2', 'schema', 'legacy', 'v1_legacy', 'payload'] },
      { label: 'Celery retry queue storm', terms: ['celery', 'retry', 'queue', 'dead-letter'] },
    ],
    minGroupsForMatch: 2,
    build: buildPythonSchemaTracebackLog,
  },
  {
    id: 'redis-cache-stampede',
    shortLabel: 'Redis stampede',
    title: 'Catalog 504 timeouts from cache stampede',
    service: 'catalog-api',
    stack: 'JSON · Redis',
    defaultWindow: '1h',
    summary: 'Synchronized 09:00:00Z TTL expiry with Redis maxmemory eviction pushes unguarded reads onto the PostgreSQL replica.',
    plantedRootCause:
      'Synchronized TTL expiration (without jitter) of 14,200 hot catalog keys at 09:00:00Z combined with Redis maxmemory eviction caused a cache stampede (no singleflight locking), saturating the Postgres read-replica and returning HTTP 504s.',
    conceptGroups: [
      { label: 'Cache stampede / miss storm', terms: ['stampede', 'cache miss', 'thundering herd', 'singleflight', 'hit ratio'] },
      { label: 'Synchronized TTL expiry', terms: ['ttl', 'expir', 'jitter'] },
      { label: 'Redis maxmemory eviction', terms: ['maxmemory', 'evict', 'redis', 'lru'] },
      { label: 'Read-replica saturation / 504', terms: ['replica', '504', 'deadline exceeded', 'cpu'] },
    ],
    minGroupsForMatch: 2,
    build: buildRedisCacheStampedeLog,
  },
  {
    id: 'tls-cert-rotation',
    shortLabel: 'TLS cert expired',
    title: 'Introspection 503s after expired mTLS reload',
    service: 'auth-service',
    stack: 'Go · mTLS',
    defaultWindow: '1h',
    summary: 'Automated Vault secret rotation loads an already-expired certificate for token-signer.internal, breaking every handshake.',
    plantedRootCause:
      'Automated secret rotation reloaded an already-expired mTLS certificate bundle (/etc/certs/token-signer.pem, notAfter exceeded) from Vault, causing x509 handshake failures across token-signer.internal and 503 errors on /oauth/introspect.',
    conceptGroups: [
      { label: 'Expired TLS / x509 certificate', terms: ['expired', 'x509', 'notafter', 'certificate'] },
      { label: 'Secret rotation reload', terms: ['rotation', 'reloaded', 'vault', 'bundle', 'token-signer.pem'] },
      { label: 'mTLS handshake failure', terms: ['mtls', 'tls', 'handshake', 'token-signer'] },
      { label: 'Introspection 503 outage', terms: ['503', 'introspect', 'signer_unreachable'] },
    ],
    minGroupsForMatch: 2,
    build: buildTlsCertRotationLog,
  },
];

let cachedFullSamples: SampleIncidentFull[] | null = null;

export function getAllSampleIncidents(): SampleIncidentFull[] {
  if (cachedFullSamples) return cachedFullSamples;

  cachedFullSamples = SAMPLE_DEFS.map((def) => {
    const rawLog = def.build();
    const preview = preprocessLogs(rawLog, {
      service: def.service,
      window: def.defaultWindow,
      topN: 12,
      dropRoutineNoise: true,
      redactSensitive: true,
    });
    return {
      id: def.id,
      shortLabel: def.shortLabel,
      title: def.title,
      service: def.service,
      stack: def.stack,
      defaultWindow: def.defaultWindow,
      summary: def.summary,
      plantedRootCause: def.plantedRootCause,
      conceptGroups: def.conceptGroups,
      minGroupsForMatch: def.minGroupsForMatch,
      rawLog,
      rawLineCount: preview.stats.rawLines,
      rawTokensEst: preview.stats.rawTokensEst,
      condensedTokensEst: preview.stats.condensedTokensEst,
      tokenReductionPct: preview.stats.tokenReductionPct,
      patternsKept: preview.stats.patternsKept,
      uniqueStackTraces: preview.stats.uniqueStackTraces,
    };
  });

  return cachedFullSamples;
}

export function getSampleIncidentById(id: string): SampleIncidentFull | undefined {
  return getAllSampleIncidents().find((s) => s.id === id);
}

export function getSampleIncidentMetas(): SampleIncidentMeta[] {
  return getAllSampleIncidents().map(({ rawLog: _raw, ...meta }) => meta);
}
