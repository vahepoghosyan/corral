import { Global, Module } from '@nestjs/common';
import { RealtimeService } from './realtime.service';

/**
 * Global: `RealtimeService` is injectable everywhere. The connection gateway
 * (`RealtimeGateway`) is registered by the auth module, which provides the
 * `SocketAuthenticator` it needs.
 */
@Global()
@Module({
  providers: [RealtimeService],
  exports: [RealtimeService],
})
export class RealtimeModule {}
