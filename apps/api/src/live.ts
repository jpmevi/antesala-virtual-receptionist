import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { Subject, filter, type Observable } from 'rxjs';
import { CHANNEL, type Change } from './changes.ts';
import { CONFIG, type Config } from './config.ts';


/**
 * Tells every open screen what changed. It uses PostgreSQL's own NOTIFY, sent inside the same
 * transaction as the change: screens hear about it only if it was saved, whichever instance saved it.
 */
@Injectable()
export class Live implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Live');
  private readonly changes = new Subject<Change>();
  private client: Client | null = null;
  private stopped = false;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  onModuleInit() {
    return this.connect();
  }

  onApplicationShutdown() {
    this.stopped = true;
    this.changes.complete();
    void this.client?.end().catch(() => {});
  }

  of(businessId: string): Observable<Change> {
    return this.changes.pipe(filter((change) => change.businessId === businessId));
  }

  private async connect() {
    if (this.stopped) return;
    try {
      const client = new Client({ connectionString: this.config.DATABASE_URL_UNPOOLED ?? this.config.DATABASE_URL, keepAlive: true });
      client.on('notification', ({ payload }) => {
        if (payload) this.changes.next(JSON.parse(payload) as Change);
      });
      client.once('error', (error) => {
        this.logger.warn(`Lost the live connection: ${error.message}`);
        void client.end().catch(() => {});
        this.retry();
      });
      await client.connect();
      this.client = client;
      await client.query(`listen ${CHANNEL}`);
    } catch (error) {
      this.logger.warn(`Could not open the live connection: ${(error as Error).message}`);
      this.retry();
    }
  }

  private retry() {
    if (!this.stopped) setTimeout(() => void this.connect(), 2000).unref();
  }
}
