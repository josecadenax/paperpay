import jwt from 'jsonwebtoken';
import {
  ACCESS_TOKEN_EXPIRATION_HOURS,
  AUTHOR_SESSION_EXPIRATION_HOURS,
  AUTHOR_TOKEN_AUDIENCE,
  JWTAccessTokenClaims,
  JWTAuthorTokenClaims,
} from '@paperpay/shared';
import { config } from '../config';

export class JwtService {
  private secret: string;

  constructor() {
    this.secret = config.jwtSecret;
  }

  public issueAccessToken(payload: { sub: string; paperId: string; txHash: string }): string {
    return jwt.sign(
      {
        sub: payload.sub,
        paperId: payload.paperId,
        txHash: payload.txHash,
      },
      this.secret,
      {
        expiresIn: `${ACCESS_TOKEN_EXPIRATION_HOURS}h`,
      }
    );
  }

  public verifyAccessToken(token: string): JWTAccessTokenClaims | null {
    try {
      // Rechaza un token de autor: solo valen tokens de lectura (sin audiencia).
      const decoded = jwt.verify(token, this.secret) as JWTAccessTokenClaims & { aud?: string };
      if (decoded.aud === AUTHOR_TOKEN_AUDIENCE) return null;
      return decoded;
    } catch {
      return null;
    }
  }

  /** Emite la sesión del autor (#77). Audiencia aparte del token de lectura. */
  public issueAuthorToken(payload: { sub: string }): string {
    return jwt.sign({ sub: payload.sub }, this.secret, {
      audience: AUTHOR_TOKEN_AUDIENCE,
      expiresIn: `${AUTHOR_SESSION_EXPIRATION_HOURS}h`,
    });
  }

  /** Verifica una sesión de autor; exige la audiencia `author`. */
  public verifyAuthorToken(token: string): JWTAuthorTokenClaims | null {
    try {
      const decoded = jwt.verify(token, this.secret, {
        audience: AUTHOR_TOKEN_AUDIENCE,
      }) as JWTAuthorTokenClaims;
      return decoded;
    } catch {
      return null;
    }
  }
}

export const jwtService = new JwtService();
