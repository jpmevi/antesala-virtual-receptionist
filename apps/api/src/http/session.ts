import { Inject, Injectable, createParamDecorator, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import { CONFIG, type Config } from '../config.ts';
import { Businesses, SANDBOX_HOURS, type LoadedBusiness } from '../desk/businesses.ts';
import { Problem } from './errors.ts';

export const COOKIE = 'antesala';
type WithDesk = Request & { desk?: LoadedBusiness; cookies: Record<string, string | undefined> };

@Injectable()
export class Sessions {
  private readonly key: Uint8Array;
  constructor(@Inject(CONFIG) private readonly config: Config, @Inject(Businesses) private readonly businesses: Businesses) {
    this.key = new TextEncoder().encode(config.SESSION_SECRET);
  }

  async give(response: Response, businessId: string) {
    const token = await new SignJWT({ b: businessId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${SANDBOX_HOURS}h`).sign(this.key);
    const options: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: this.config.WEB_ORIGIN.startsWith('https://'), path: '/api', maxAge: SANDBOX_HOURS * 3_600_000 };
    response.cookie(COOKIE, token, options);
  }

  /** The business of an earlier visit, or null when there is none or it has expired. */
  async find(request: WithDesk): Promise<LoadedBusiness | null> {
    try {
      return await this.businesses.load(await this.read(request));
    } catch (error) {
      if (error instanceof Problem) return null;
      throw error;
    }
  }

  async read(request: WithDesk): Promise<string> {
    const token = request.cookies[COOKIE];
    if (!token) throw new Problem('expired');
    try {
      const { payload } = await jwtVerify(token, this.key, { algorithms: ['HS256'] });
      if (typeof payload.b === 'string') return payload.b;
    } catch {
      // Falls through to the same answer as a missing session.
    }
    throw new Problem('expired');
  }
}

/** Browsers send Origin with every write, so another site cannot use the visitor's cookie. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Config) {}
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.method === 'GET' || request.method === 'HEAD') return true;
    if (request.headers.origin !== this.config.WEB_ORIGIN) throw new Problem('forbidden');
    return true;
  }
}

/** Loads the visitor's own business. Every query after this is limited to it. */
@Injectable()
export class DeskGuard implements CanActivate {
  constructor(@Inject(Sessions) private readonly sessions: Sessions, @Inject(Businesses) private readonly businesses: Businesses) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<WithDesk>();
    request.desk = await this.businesses.load(await this.sessions.read(request));
    return true;
  }
}

export const Desk = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<WithDesk>().desk!);
