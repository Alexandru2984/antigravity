import { Module, MiddlewareConsumer, RequestMethod } from '@nestjs/common';
import { ProxyController } from './proxy.controller';
import { RequestIdMiddleware } from '../middleware/request-id.middleware';

@Module({
  controllers: [ProxyController],
})
export class ProxyModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestIdMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
