import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './modules/app.module';
import { ValidationPipe } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { join } from 'path';
import * as express from 'express';
import { corsOriginCallback } from './common/cors.util';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // CORS allow-list comes from CORS_ORIGIN (see common/cors.util.ts)
  app.enableCors({
    origin: corsOriginCallback,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  });
  // Behind nginx / a TLS-terminating gateway: trust the proxy for client IP & protocol
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);
  (app.getHttpAdapter().getInstance() as any).disable('x-powered-by');
  // static for uploaded files
  // Also mounted under /api/uploads so files resolve through the frontend's
  // /api proxy when the site is reached without nginx in front.
  const uploadsStatic = express.static(join(process.cwd(), 'uploads'), {
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  });
  app.use('/uploads', uploadsStatic);
  app.use('/api/uploads', uploadsStatic);
  app.setGlobalPrefix('api');
  app.useWebSocketAdapter(new IoAdapter(app));
  // enableImplicitConversion so query-string DTOs (e.g. ?page=1&limit=20) get
  // their declared number/boolean fields coerced before @IsInt()/@IsBoolean()
  // run — without it every such field needs an explicit @Type() decorator or
  // validation 400s on the (always-string) query value. This was missed on
  // TicketFilterDto and AnnouncementFilterDto/NotificationFilterDto; fixing it
  // globally here prevents the same bug in every future query DTO.
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  }));
  // Default to 3001 to avoid clashing with Next.js dev server on 3000
  const port = Number(process.env.PORT || 3001);
  await app.listen(port);
}

bootstrap();
