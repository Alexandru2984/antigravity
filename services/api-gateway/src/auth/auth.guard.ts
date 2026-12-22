import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';

export const JWT_ISSUER = 'polymarket';

export const IS_PUBLIC_KEY = 'isPublic';
/** Mark a route as public (no JWT required) */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface JwtPayload {
  sub: string; // user UUID
  email: string;
  roles: string[];
  typ?: string; // Guardian token type; only "access" may call the API
  iat: number;
  exp: number;
}

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context
      .switchToHttp()
      .getRequest<FastifyRequest & { user?: JwtPayload }>();
    const token = this.extractToken(request);

    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException('Missing authorization token');
    }

    try {
      const payload: JwtPayload = await this.jwtService.verifyAsync(token, {
        algorithms: ['RS256'],
        issuer: JWT_ISSUER,
      });
      if (payload.typ !== undefined && payload.typ !== 'access') {
        throw new Error(`unexpected token type "${payload.typ}"`);
      }
      request.user = payload;
    } catch (err) {
      // Public pages still work with a stale token, just anonymously.
      if (isPublic) return true;
      this.logger.warn(`JWT verification failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid or expired token');
    }

    return true;
  }

  private extractToken(request: FastifyRequest): string | null {
    const [type, token] = (request.headers.authorization ?? '').split(' ');
    return type === 'Bearer' ? token : null;
  }
}
