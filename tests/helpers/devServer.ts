import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const VITE_BIN = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const VITE_CONFIG = path.join(REPO_ROOT, 'vite.config.ts');

export interface StartDevServerOptions {
  env?: Record<string, string | undefined>;
  startupTimeoutMs?: number;
}

export interface RunningDevServer {
  baseUrl: string;
  port: number;
  workDir: string;
  close: () => Promise<void>;
}

function allocatePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      if (!address || typeof address === 'string') {
        srv.close(() => reject(new Error('Could not allocate an ephemeral port.')));
        return;
      }
      const { port } = address;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForServerReady(
  baseUrl: string,
  child: ChildProcess,
  getLogs: () => string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Vite dev server exited prematurely with code ${child.exitCode}.\n${getLogs()}`,
      );
    }

    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
      if (response.status >= 200 && response.status < 500) {
        return;
      }
    } catch {
      // Server not accepting connections yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Timed out waiting for Vite dev server at ${baseUrl}.\n${getLogs()}`);
}

async function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return;
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 5000);
    timer.unref();

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    child.kill();
  });
}

async function removeTempDir(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rm(dirPath, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

export async function startDevServer(
  options: StartDevServerOptions = {},
): Promise<RunningDevServer> {
  const port = await allocatePort();
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'christmas-tree-api-test-'));
  const baseUrl = `http://127.0.0.1:${port}`;

  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  if (options.env) {
    for (const [key, value] of Object.entries(options.env)) {
      if (value === undefined) {
        delete env[key];
      } else {
        env[key] = value;
      }
    }
  }

  const child = spawn(
    process.execPath,
    [
      VITE_BIN,
      REPO_ROOT,
      '--config',
      VITE_CONFIG,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: workDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let logs = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    logs += chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    logs += chunk.toString('utf8');
  });

  try {
    await waitForServerReady(baseUrl, child, () => logs, options.startupTimeoutMs ?? 20_000);
  } catch (error) {
    await stopChildProcess(child);
    await removeTempDir(workDir);
    throw error;
  }

  return {
    baseUrl,
    port,
    workDir,
    close: async () => {
      await stopChildProcess(child);
      await removeTempDir(workDir);
    },
  };
}
