import 'reflect-metadata';
import { Module, type DynamicModule, type INestApplication, type OnApplicationShutdown, Inject } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { Pool } from 'pg';
import { CONFIG, type Config } from './config.ts';
import { DB, POOL, createDb, createPool } from './database.ts';
import { Businesses } from './desk/businesses.ts';
import { Calendar } from './desk/calendar.ts';
import { Conversations } from './desk/conversations.ts';
import { Reports } from './desk/reports.ts';
import { DeskController, PublicController } from './http/controllers.ts';
import { ProblemFilter } from './http/errors.ts';
import { Limits } from './http/limits.ts';
import { DeskGuard, OriginGuard, Sessions } from './http/session.ts';
import { Live } from './live.ts';

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  static with(config: Config): DynamicModule {
    return {
      module: AppModule,
      controllers: [PublicController, DeskController],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: POOL, useFactory: () => createPool(config.DATABASE_URL) },
        { provide: DB, useFactory: createDb, inject: [POOL] },
        Live, Businesses, Calendar, Conversations, Reports, Limits, Sessions, DeskGuard, OriginGuard,
      ],
    };
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

export function configure(app: NestExpressApplication) {
  app.disable('x-powered-by');
  // One proxy in front: the web app, or the load balancer.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.useBodyParser('json', { limit: '32kb' });
  app.use(cookieParser());
  app.useGlobalFilters(new ProblemFilter());
  app.useGlobalGuards(app.get(OriginGuard));
  app.enableShutdownHooks();
  return app;
}

export async function createApp(config: Config): Promise<INestApplication> {
  return configure(await NestFactory.create<NestExpressApplication>(AppModule.with(config), new ExpressAdapter(), { bodyParser: false, logger: config.VERCEL ? ['warn', 'error'] : ['log', 'warn', 'error'] }));
}
