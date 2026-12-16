import { Request, Response } from 'express';
import { z } from 'zod';
import {
  AuthorChallengeResponse,
  AuthorSessionResponse,
  STELLAR_NETWORK_PASSPHRASE,
} from '@paperpay/shared';
import { jwtService } from '../services/jwt.service';
import { sep10Service } from '../services/sep10.service';
import { hasUsdcTrustline } from '../services/stellar-account.service';
import { getAuthorStore } from '../store/authors.store';

// Las entradas externas se validan con zod antes de usarlas (AGENTS.md).
const challengeSchema = z.object({
  wallet: z.string().trim().min(1, 'Falta la wallet.'),
});

const sessionSchema = z.object({
  transaction: z.string().trim().min(1, 'Falta el reto firmado.'),
});

export class AuthorsController {
  /** Paso 1 del login: devuelve un reto SEP-10 para que la wallet lo firme. */
  public postChallenge(req: Request, res: Response): void {
    const parsed = challengeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    try {
      const transaction = sep10Service.buildChallenge(parsed.data.wallet);
      const response: AuthorChallengeResponse = {
        transaction,
        networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
      };
      res.status(200).json(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo crear el reto.';
      res.status(400).json({ error: 'INVALID_WALLET', message });
    }
  }

  /** Paso 2: verifica el reto firmado y abre la sesión del autor. */
  public async postSession(req: Request, res: Response): Promise<void> {
    const parsed = sessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_BODY', message: parsed.error.issues[0]?.message ?? 'Cuerpo inválido.' });
      return;
    }

    let wallet: string;
    try {
      ({ wallet } = sep10Service.verifyChallenge(parsed.data.transaction));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'El reto no es válido.';
      res.status(401).json({ error: 'CHALLENGE_INVALID', message });
      return;
    }

    // La wallet de cobro necesita trustline de USDC: sin ella el pago por contrato
    // falla y el autor no cobra (#77, nota de Fer en #83).
    if (!(await hasUsdcTrustline(wallet))) {
      res.status(409).json({
        error: 'NO_TRUSTLINE',
        message: 'La wallet necesita una trustline de USDC para cobrar. Agrégala y vuelve a entrar.',
      });
      return;
    }

    const author = getAuthorStore().findByWallet(wallet);
    const response: AuthorSessionResponse = {
      token: jwtService.issueAuthorToken({ sub: wallet }),
      wallet,
      authorId: author?.id,
      displayName: author?.displayName,
    };
    res.status(200).json(response);
  }
}

export const authorsController = new AuthorsController();
