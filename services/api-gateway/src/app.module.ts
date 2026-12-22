import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { HealthModule } from './health/health.module';
import { ProxyModule } from './proxy/proxy.module';
import { AuthGuard } from './auth/auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { StatusController } from './status.controller';
import { ComputeController } from './compute.controller';
import { throttlerOptions } from './rate-limit/rate-limit';

@Module({
  imports: [
    // Only loads a local .env file; everything reads process.env.
    ConfigModule.forRoot(),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        algorithms: ['RS256'],
        publicKey: process.env.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n'),
      }),
    }),
    ThrottlerModule.forRoot(throttlerOptions()),
    HealthModule,
    ProxyModule,
  ],
  controllers: [StatusController, ComputeController],
  providers: [
    // Order matters: throttle first so that requests with bad credentials
    // cannot be hammered for free, then authenticate, then authorise.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
