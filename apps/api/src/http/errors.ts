import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter, type PipeTransform } from '@nestjs/common';
import type { ApiErrorCode } from '@antesala/contracts';
import type { Response } from 'express';
import type { ZodType } from 'zod';

const STATUS: Record<ApiErrorCode, number> = { invalid: 400, expired: 401, forbidden: 403, not_found: 404, slot_taken: 409, closed: 409, too_many: 429, server: 500 };

/** An error the interface knows how to explain. */
export class Problem extends HttpException {
  constructor(readonly code: ApiErrorCode) {
    super({ error: code }, STATUS[code]);
  }
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return response.end();
    if (error instanceof Problem) return response.status(error.getStatus()).json({ error: error.code });
    const status = error instanceof HttpException ? error.getStatus() : ((error as { status?: number })?.status ?? 500);
    if (status === 404) return response.status(404).json({ error: 'not_found' });
    if (status < 500) return response.status(status).json({ error: 'invalid' });
    this.logger.error(error);
    return response.status(500).json({ error: 'server' });
  }
}

export class Valid<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new Problem('invalid');
    return result.data;
  }
}
