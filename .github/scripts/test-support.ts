import { mock } from 'node:test';

import type { Fetch } from './create-jira-pr-ticket.ts';

/** One request the code under test sent through `fetch`. */
export interface RecordedRequest {
  method: string;
  url: string;
  origin: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

/** What a stubbed endpoint answers. `fail` makes `fetch` itself reject, like a dead network. */
export interface Reply {
  status?: number;
  statusText?: string;
  body?: unknown;
  text?: string;
  fail?: 'connection' | 'timeout';
}

/** The JSON body of a request a test expects was sent. */
export function bodyOf<T>(request: RecordedRequest | undefined): T {
  if (!request) throw new Error('expected a request, but none was sent');
  return request.body as T;
}

export type Handler = (request: RecordedRequest) => Reply | undefined;

type PathMatcher = string | RegExp;

/** A `fetch` stand-in that lets a test see every request and control every answer. */
export class FakeFetch {
  readonly requests: RecordedRequest[] = [];
  readonly unmatched: RecordedRequest[] = [];
  private readonly handlers: Handler[] = [];

  /** Hand this to `withFetch`; it records each request and answers from the handlers. */
  readonly fetch: Fetch = async (input, init) => this.answer(input, init);

  /** First registered handler that answers wins, so register specific routes first. */
  use(handler: Handler): this {
    this.handlers.push(handler);
    return this;
  }

  on({
    method,
    path,
    reply,
  }: {
    method: string;
    path: PathMatcher;
    reply: Reply | ((request: RecordedRequest) => Reply);
  }): this {
    return this.use((request) => {
      if (request.method !== method) return undefined;
      const hit = typeof path === 'string' ? request.path === path : path.test(request.path);
      if (!hit) return undefined;
      return typeof reply === 'function' ? reply(request) : reply;
    });
  }

  matching(method: string, path?: PathMatcher): RecordedRequest[] {
    return this.requests.filter(
      (request) =>
        request.method === method &&
        (path === undefined ||
          (typeof path === 'string' ? request.path === path : path.test(request.path)))
    );
  }

  private answer(input: URL | string, init: RequestInit = {}): Response {
    const url = new URL(typeof input === 'string' ? input : input.href);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries((init.headers ?? {}) as Record<string, string>)) {
      headers[key] = value;
    }
    const request: RecordedRequest = {
      method: (init.method ?? 'GET').toUpperCase(),
      url: url.href,
      origin: url.origin,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    this.requests.push(request);
    for (const handler of this.handlers) {
      const reply = handler(request);
      if (!reply) continue;
      if (reply.fail === 'timeout') {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      }
      if (reply.fail === 'connection') throw new TypeError('fetch failed');
      const status = reply.status ?? 200;
      const noBody = reply.body === undefined && reply.text === undefined;
      const payload = reply.text ?? (noBody ? '' : JSON.stringify(reply.body));
      return new Response(status === 204 ? null : payload, {
        status,
        statusText: reply.statusText ?? '',
      });
    }
    this.unmatched.push(request);
    return new Response(JSON.stringify({ message: 'unmocked' }), {
      status: 404,
      statusText: 'Not Found',
    });
  }
}

export interface Captured<T> {
  stdout: string;
  stderr: string;
  result: T;
}

/** Run `fn` while collecting everything it prints with `console.log` / `console.error`. */
export async function capture<T>(fn: () => T | Promise<T>): Promise<Captured<T>> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = mock.method(console, 'log', (...args: unknown[]) => {
    stdout.push(args.map(String).join(' '));
  });
  const error = mock.method(console, 'error', (...args: unknown[]) => {
    stderr.push(args.map(String).join(' '));
  });
  try {
    const result = await fn();
    return { stdout: stdout.join('\n'), stderr: stderr.join('\n'), result };
  } finally {
    log.mock.restore();
    error.mock.restore();
  }
}

/** Run `fn` with `vars` set on `process.env` (a null value unsets), then put it back. */
export async function withEnv<T>(
  vars: Record<string, string | null>,
  fn: () => T | Promise<T>
): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
