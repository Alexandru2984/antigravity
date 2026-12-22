import { Injectable, NestMiddleware } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { ServerResponse } from 'http';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: FastifyRequest, res: ServerResponse, next: () => void) {
    const supplied = req.headers['x-request-id'];
    // The id ends up in every service's logs, so only accept harmless ones.
    const requestId =
      typeof supplied === 'string' && /^[\w.-]{1,64}$/.test(supplied)
        ? supplied
        : uuidv4();
    req.headers['x-request-id'] = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  }
}
