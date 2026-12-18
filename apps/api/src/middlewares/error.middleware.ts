import type { ErrorRequestHandler } from 'express';

/**
 * Traduce los errores del body parser a JSON, para que el formulario del autor
 * reciba siempre `{ error, message }` y no el HTML por defecto de Express.
 * - entity.too.large: el PDF pasa del tope (15 MB) -> 413.
 * - entity.parse.failed: el JSON del cuerpo viene roto -> 400.
 */
export const errorMiddleware: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const type = typeof err?.type === 'string' ? err.type : '';

  if (type === 'entity.too.large') {
    res.status(413).json({
      error: 'PDF_TOO_LARGE',
      message: 'El PDF pasa del tope de 15 MB. Súbelo más ligero.',
    });
    return;
  }

  if (type === 'entity.parse.failed') {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'El cuerpo de la petición no es JSON válido.',
    });
    return;
  }

  console.error('[HTTP] error no manejado', err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado.' });
};
