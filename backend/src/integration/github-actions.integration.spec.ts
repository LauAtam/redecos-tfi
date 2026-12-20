import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';

interface CronRunnerOptions {
  backendUrl?: string;
  cronSecret?: string;
  maxAttempts?: number;
  retryDelayMs?: number;
}

/**
 * Mirrors the exact fail-closed validation and retry contract of
 * `.github/workflows/expire-buy-groups-cron.yml`.
 */
async function runExpireCronContract({
  backendUrl,
  cronSecret,
  maxAttempts = 3,
  retryDelayMs = 5,
}: CronRunnerOptions): Promise<{ exitCode: number; attempts: number }> {
  if (!backendUrl || !cronSecret) {
    return { exitCode: 1, attempts: 0 };
  }

  const endpoint = `${backendUrl.replace(/\/+$/, '')}/buy-groups/internal/expire`;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'X-Cron-Secret': cronSecret,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        return { exitCode: 0, attempts: attempt };
      }
    } catch {
      // Transient connection errors are retried just like `curl -fsS`.
    }
    if (attempt < maxAttempts && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  return { exitCode: 1, attempts: maxAttempts };
}

describe('GitHub Actions workflows & cron HTTP contract', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const ciWorkflowPath = path.join(repoRoot, '.github', 'workflows', 'ci.yml');
  const cronWorkflowPath = path.join(
    repoRoot,
    '.github',
    'workflows',
    'expire-buy-groups-cron.yml',
  );

  it('validates ci.yml secret-hygiene regex on synthetic leaks and tracked repo files', () => {
    const ciYaml = fs.readFileSync(ciWorkflowPath, 'utf8');
    expect(ciYaml).toContain('security-hygiene');
    expect(ciYaml).toContain('git ls-files');
    expect(ciYaml).toContain('git grep -n -E');

    const regexMatch = ciYaml.match(/git grep -n -E '([^']+)'/);
    expect(regexMatch).not.toBeNull();
    const hygieneRegex = new RegExp(regexMatch![1]);

    // Assemble synthetic test patterns dynamically so no forbidden literal appears in source.
    const syntheticKeyHeader = ['BEGIN', 'RSA', 'PRIVATE', 'KEY'].join(' ');
    const syntheticMpToken =
      ['APP', 'USR'].join('_') + '-' + '1'.repeat(12) + '-' + '123456' + '-' + 'a'.repeat(20);
    const syntheticSbSecret = ['sb', 'secret'].join('_') + '_' + 'x'.repeat(24);
    const syntheticBrevoApiKey = ['xkeysib', 'a'.repeat(24)].join('-');
    const syntheticBrevoSmtpKey = ['xsmtpsib', 'b'.repeat(24)].join('-');

    expect(hygieneRegex.test(syntheticKeyHeader)).toBe(true);
    expect(hygieneRegex.test(syntheticMpToken)).toBe(true);
    expect(hygieneRegex.test(syntheticSbSecret)).toBe(true);
    expect(hygieneRegex.test(syntheticBrevoApiKey)).toBe(true);
    expect(hygieneRegex.test(syntheticBrevoSmtpKey)).toBe(true);
    expect(hygieneRegex.test('const ok = "redeco-safe-placeholder";')).toBe(false);

    let grepExitCode = 0;
    let grepOutput = '';
    try {
      grepOutput = execFileSync(
        'git',
        ['grep', '-n', '-E', regexMatch![1], '--', ':!.github/workflows/ci.yml'],
        { cwd: repoRoot, encoding: 'utf8' },
      );
    } catch (error: any) {
      grepExitCode = error.status ?? 1;
      grepOutput = error.stdout || '';
    }
    // Exit code 1 means zero matches found (clean repository).
    expect(grepExitCode).toBe(1);
    expect(grepOutput.trim()).toBe('');
  });

  it('validates expire-buy-groups-cron.yml schedule, manual dispatch, and required secrets', () => {
    const cronYaml = fs.readFileSync(cronWorkflowPath, 'utf8');
    expect(cronYaml).toContain('cron: "5 3 * * *"');
    expect(cronYaml).toContain('workflow_dispatch:');
    expect(cronYaml).toContain('secrets.BACKEND_URL');
    expect(cronYaml).toContain('secrets.CRON_SECRET');
    expect(cronYaml).toContain('/buy-groups/internal/expire');
    expect(cronYaml).toContain('X-Cron-Secret');
    expect(cronYaml).toContain('for attempt in 1 2 3');
  });

  describe('expire-buy-groups-cron HTTP retry/auth contract', () => {
    let server: http.Server;
    let baseUrl: string;
    let hits: number;
    let handler: (req: http.IncomingMessage, res: http.ServerResponse, hit: number) => void;

    beforeAll(async () => {
      server = http.createServer((req, res) => {
        hits++;
        handler(req, res, hits);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${address.port}`;
    });

    beforeEach(() => {
      hits = 0;
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    });

    it('recovers from Render cold-start 502 and succeeds on retry with valid X-Cron-Secret', async () => {
      const seenRequests: Array<{ method?: string; url?: string; secret?: string | string[] }> = [];
      handler = (req, res, hit) => {
        seenRequests.push({
          method: req.method,
          url: req.url,
          secret: req.headers['x-cron-secret'],
        });
        if (hit === 1) {
          res.writeHead(502);
          res.end('Bad Gateway');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      };

      const result = await runExpireCronContract({
        backendUrl: `${baseUrl}/`,
        cronSecret: 'valid-cron-secret',
      });
      expect(result).toEqual({ exitCode: 0, attempts: 2 });
      expect(hits).toBe(2);
      expect(seenRequests).toEqual([
        { method: 'POST', url: '/buy-groups/internal/expire', secret: 'valid-cron-secret' },
        { method: 'POST', url: '/buy-groups/internal/expire', secret: 'valid-cron-secret' },
      ]);
    });

    it('fails after 3 attempts on persistent 401 unauthorized response', async () => {
      handler = (_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Unauthorized' }));
      };

      const result = await runExpireCronContract({
        backendUrl: baseUrl,
        cronSecret: 'wrong-secret',
      });
      expect(result).toEqual({ exitCode: 1, attempts: 3 });
      expect(hits).toBe(3);
    });

    it('fails closed without making HTTP requests when secrets are empty', async () => {
      handler = (_req, res) => {
        res.writeHead(200);
        res.end();
      };

      expect(await runExpireCronContract({ backendUrl: '', cronSecret: 'abc' })).toEqual({
        exitCode: 1,
        attempts: 0,
      });
      expect(await runExpireCronContract({ backendUrl: baseUrl, cronSecret: '' })).toEqual({
        exitCode: 1,
        attempts: 0,
      });
      expect(hits).toBe(0);
    });
  });
});
