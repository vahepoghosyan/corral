import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, MeDto, ServerToClientEvents } from '@corral/shared';
import { BASE_URL, MAILPIT_URL, uniq } from './env';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface RecordedEvent {
  event: string;
  args: unknown[];
  at: number;
}

/** A connected tab: every server event is recorded so tests can wait for one. */
export class Tab {
  readonly events: RecordedEvent[] = [];
  constructor(readonly socket: ClientSocket) {
    socket.onAny((event: string, ...args: unknown[]) => this.events.push({ event, args, at: Date.now() }));
  }

  /** Emits with an ack and resolves with the server's reply. */
  ask<T = unknown>(event: string, payload: unknown): Promise<T> {
    return new Promise((resolve) => (this.socket.emit as (...a: unknown[]) => void)(event, payload, resolve));
  }

  emit(event: string, payload: unknown) {
    (this.socket.emit as (...a: unknown[]) => void)(event, payload);
  }

  /** Resolves with the first recorded event (past or future) matching `pred`, or null after `ms`. */
  async waitFor(pred: (e: RecordedEvent) => boolean, ms = 3000): Promise<RecordedEvent | null> {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const hit = this.events.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 25));
    }
    return null;
  }

  clear() {
    this.events.length = 0;
  }

  close() {
    this.socket.close();
  }
}

/** One browser's worth of API access: its own cookie jar, plus sockets that reuse the cookie. */
export class ApiClient {
  private constructor(
    readonly http: APIRequestContext,
    readonly label: string,
  ) {}

  me?: MeDto;

  static async create(label = 'e2e'): Promise<ApiClient> {
    return new ApiClient(await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { 'user-agent': `e2e/${label}` } }), label);
  }

  static async signedIn(email: string, password: string, label = email): Promise<ApiClient> {
    const c = await ApiClient.create(label);
    const res = await c.post('/auth/login', { email, password, remember: false });
    if (!res.ok()) throw new Error(`login ${email} failed: ${res.status()} ${await res.text()}`);
    c.me = await res.json();
    return c;
  }

  get(path: string) {
    return this.http.get(`/api${path}`);
  }
  post(path: string, data?: unknown) {
    return this.http.post(`/api${path}`, data === undefined ? {} : { data });
  }
  put(path: string, data?: unknown) {
    return this.http.put(`/api${path}`, data === undefined ? {} : { data });
  }
  delete(path: string) {
    return this.http.delete(`/api${path}`);
  }

  async json<T>(res: Promise<APIResponse> | APIResponse): Promise<T> {
    const r = await res;
    if (!r.ok()) throw new Error(`${r.url()} → ${r.status()} ${await r.text()}`);
    return (r.status() === 204 ? undefined : await r.json()) as T;
  }

  /** Multipart upload of one file to a chat (2.6). */
  upload(chatId: string, name: string, data: Buffer, mimeType = 'application/octet-stream') {
    return this.http.post(`/api/chats/${chatId}/attachments`, { multipart: { file: { name, mimeType, buffer: data } } });
  }

  async cookieHeader(): Promise<string> {
    const { cookies } = await this.http.storageState();
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  /** Opens a websocket tab with this client's session cookie. Rejects with the connect_error. */
  async tab(): Promise<Tab> {
    const cookie = await this.cookieHeader();
    return new Promise((resolve, reject) => {
      const socket: ClientSocket = io(BASE_URL, {
        path: '/socket.io',
        transports: ['websocket'],
        extraHeaders: cookie ? { cookie } : {},
        reconnection: false,
      });
      const tab = new Tab(socket);
      socket.once('connect', () => resolve(tab));
      socket.once('connect_error', (err) => reject(err));
    });
  }

  dispose() {
    return this.http.dispose();
  }
}

/** Polls Mailpit for the newest email to `address` and returns its plain text. */
export async function waitForMail(address: string, timeoutMs = 10_000): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const list = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`)).json()) as {
      messages: { ID: string }[];
    };
    if (list.messages?.length) {
      const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${list.messages[0].ID}`)).json()) as { Text: string };
      return msg.Text;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${address} within ${timeoutMs} ms`);
}

export function resetLinkFrom(text: string): string {
  const m = /(https?:\/\/\S+\/reset-password\?token=\S+)/.exec(text);
  if (!m) throw new Error(`no reset link in:\n${text}`);
  return m[1];
}

/** Registers `n` fresh users (signed in), named `<prefix>_<n>_<suffix>`. */
export async function registerUsers(prefix: string, n: number): Promise<ApiClient[]> {
  const id = uniq();
  const out: ApiClient[] = [];
  for (let i = 0; i < n; i++) {
    const c = await ApiClient.create(`${prefix}${i}`);
    c.me = await c.json<MeDto>(c.post('/auth/register', { email: `${prefix}${i}-${id}@example.com`, username: `${prefix}${i}_${id}`, password: 'password123' }));
    out.push(c);
  }
  return out;
}
