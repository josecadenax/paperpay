import { NextFunction, Request, Response } from 'express';
import { jwtService } from '../services/jwt.service';

/**
 * Exige una sesión de autor válida (token con audiencia `author`, #77). Deja la
 * wallet autenticada en `res.locals.authorWallet` para el controlador. Un token
 * de lectura no sirve aquí: `verifyAuthorToken` exige la audiencia `author`.
 */
export function requireAuthor(req: Request, res: Response, next: NextFunction): void {
  const header = (req.header('authorization') ?? '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    res.status(401).json({ error: 'NO_AUTH', message: 'Falta el token de autor.' });
    return;
  }

  const claims = jwtService.verifyAuthorToken(match[1]);
  if (!claims) {
    res.status(401).json({ error: 'INVALID_AUTH', message: 'La sesión de autor no es válida o expiró.' });
    return;
  }

  res.locals.authorWallet = claims.sub;
  next();
}
