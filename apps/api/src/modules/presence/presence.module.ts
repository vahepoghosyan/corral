import { Module } from '@nestjs/common';
import { PresenceGateway } from './presence.gateway';
import { PresenceService } from './presence.service';

/**
 * Online/AFK/offline (2.2). Per-tab activity is stored in Redis with a TTL heartbeat,
 * aggregated per user across all replicas, and pushed in batches.
 */
@Module({
  providers: [PresenceService, PresenceGateway],
  exports: [PresenceService],
})
export class PresenceModule {}
