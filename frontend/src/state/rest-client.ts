export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * 09 §9.2 REST intent client: every mutation goes through a durable command
 * intent (202 queued → applied/rejected receipt). The client owns no
 * simulation state and exposes no local mutation methods.
 */
export class RestClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    // Bound wrapper, never the raw global: browsers throw "Illegal invocation"
    // when fetch is called as an instance method (this = RestClient), which
    // silently killed status polling in the browser bundle (#42).
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
  ) {}

  async getStatus(): Promise<Response> {
    return this.fetchImpl(`${this.baseUrl}/api/v1/world/status`);
  }

  async postWorldCommand(commandId: string, action: string, params: unknown): Promise<Response> {
    return this.post('/api/v1/world/commands', { commandId, action, params });
  }

  async setSpeed(commandId: string, speed: number): Promise<Response> {
    return this.post('/api/v1/sim/speed', { commandId, speed });
  }

  async setPaused(commandId: string, paused: boolean): Promise<Response> {
    return this.post('/api/v1/sim/pause', { commandId, paused });
  }

  private async post(path: string, body: unknown): Promise<Response> {
    return this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify(body),
    });
  }
}
