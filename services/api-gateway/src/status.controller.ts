import { Controller, Get } from '@nestjs/common';
import axios from 'axios';
import { Public } from './auth/auth.guard';

export interface NodeStatus {
  name: string;
  port: number;
  status: 'online' | 'offline';
  latency?: number;
}

const CACHE_TTL_MS = 10_000;
const PROBE_TIMEOUT_MS = 1_500;

const NODES = [
  { name: 'Brainfuck', port: 4020, host: 'brainfuck-service' },
  { name: 'Assembly', port: 4021, host: 'assembly-service' },
  { name: 'COBOL', port: 4022, host: 'cobol-service' },
  { name: 'Clojure', port: 4023, host: 'clojure-service' },
  { name: 'Julia', port: 4054, host: 'julia-service' },
  { name: 'Prolog', port: 4055, host: 'prolog-service' },
  { name: 'Elixir', port: 4057, host: 'elixir-service' },
  { name: 'Scala', port: 4058, host: 'scala-service' },
  { name: 'Lua', port: 4059, host: 'lua-service' },
  { name: 'R', port: 4060, host: 'r-service' },
  { name: 'PHP', port: 4061, host: 'php-service' },
  { name: 'Zig', port: 4062, host: 'zig-service' },
  { name: 'Swift', port: 4063, host: 'swift-service' },
  { name: 'Nim', port: 4064, host: 'nim-service' },
  { name: 'Odin', port: 4065, host: 'odin-service' },
  { name: 'Haskell', port: 4035, host: 'contract-validator' },
];

@Public()
@Controller('api/v1/polyglot-status')
export class StatusController {
  private cached?: { expiresAt: number; result: Promise<NodeStatus[]> };

  /**
   * One public request would otherwise fan out to every worker, so concurrent
   * and repeated callers share a single probe round.
   */
  @Get()
  getStatus(): Promise<NodeStatus[]> {
    const now = Date.now();
    if (!this.cached || this.cached.expiresAt <= now) {
      this.cached = {
        expiresAt: now + CACHE_TTL_MS,
        result: Promise.all(NODES.map((node) => this.probe(node))),
      };
    }
    return this.cached.result;
  }

  private async probe(node: (typeof NODES)[number]): Promise<NodeStatus> {
    const { name, port, host } = node;
    const startedAt = Date.now();
    try {
      // Any HTTP answer proves the worker is alive; its body stays private.
      await axios.get(`http://${host}:${port}/health`, {
        timeout: PROBE_TIMEOUT_MS,
        maxContentLength: 64 * 1024,
        validateStatus: () => true,
      });
      return {
        name,
        port,
        status: 'online',
        latency: Date.now() - startedAt,
      };
    } catch {
      return { name, port, status: 'offline' };
    }
  }
}
