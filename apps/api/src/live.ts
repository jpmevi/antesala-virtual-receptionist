import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Client } from 'pg';
import { Subject, defer, filter, finalize, type Observable } from 'rxjs';
import { CHANNEL, type Change } from './changes.ts';
import { CONFIG, type Config } from './config.ts';
import { verified } from './database.ts';

/**
 * Tells every open screen what changed. It uses PostgreSQL's own NOTIFY, sent inside the same
 * transaction as the change: screens hear about it only if it was saved, whichever instance saved it.
 */
@Injectable()
export class Live implements OnApplicationShutdown {
  private readonly logger = new Logger('Live');
  private readonly changes = new Subject<Change>();
  private client: Client | null = null;
  private opening: Promise<void> | null = null;
  private listeners = 0;
  private stopped = false;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  onApplicationShutdown() {
    this.stopped = true;
    this.changes.complete();
    this.close();
  }

  of(businessId: string): Observable<Change> {
    return defer(() => {
      this.listeners += 1;
      return this.changes.pipe(filter((change) => change.businessId === businessId), finalize(() => {
        this.listeners -= 1;
        // With nobody watching, the database is free to go to sleep. The wait covers a page being reloaded.
        setTimeout(() => {
          if (!this.listeners) this.close();
        }, 5000).unref();
      }));
    });
  }

  /** Opens the connection for the first screen that watches. The rest share it. */
  connect(): Promise<void> {
    if (this.client || this.stopped) return Promise.resolve();
    this.opening ??= this.open().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async open() {
    const client = new Client({ connectionString: verified(this.config.DATABASE_URL_UNPOOLED ?? this.config.DATABASE_URL), keepAlive: true });
    client.on('notification', ({ payload }) => {
      if (payload) this.changes.next(JSON.parse(payload) as Change);
    });
    client.on('error', (error) => {
      if (this.client !== client) return;
      this.logger.warn(`Lost the live connection: ${error.message}`);
      this.close();
      this.retry();
    });
    try {
      await client.connect();
      await client.query(`listen ${CHANNEL}`);
      this.client = client;
      if (this.stopped) this.close();
    } catch (error) {
      this.logger.warn(`Could not open the live connection: ${(error as Error).message}`);
      void client.end().catch(() => {});
      this.retry();
    }
  }

  private close() {
    const { client } = this;
    this.client = null;
    void client?.end().catch(() => {});
  }

  private retry() {
    setTimeout(() => {
      if (this.listeners) void this.connect();
    }, 2000).unref();
  }
}
