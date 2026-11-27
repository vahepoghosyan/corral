import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(AppConfig);

  // Behind nginx: trust exactly the proxy hops we run (nginx appends the real client address).
  // `true` would take the left-most X-Forwarded-For entry, which any client can forge
  // to dodge IP rate limits or fake the IP on the sessions screen.
  app.set('trust proxy', config.get('TRUST_PROXY_HOPS'));
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();

  const ioAdapter = new RedisIoAdapter(app);
  await ioAdapter.connectToRedis(config.get('REDIS_URL'));
  app.useWebSocketAdapter(ioAdapter);

  const port = config.get('PORT');
  await app.listen(port, '0.0.0.0');
  Logger.log(`API listening on :${port} (instance ${config.get('INSTANCE_ID')})`, 'Bootstrap');
}

void bootstrap();
