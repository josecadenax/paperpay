import type { ErrorRequestHandler } from 'express';

/**
 * Traduce los errores del body parser a JSON, para que el formulario del autor
 * reciba siempre `{ error, message }` y no el HTML por defecto de Express.
 * - entity.too.large: el cuerpo pasa del tope -> 413. El mensaje cambia según
 *   la ruta: la subida del PDF habla del tope de 15 MB; los metadatos JSON, no.
 * - entity.parse.failed: el JSON del cuerpo viene roto -> 400.
 */
export const errorMiddleware: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const type = typeof err?.type === 'string' ? err.type : '';

  if (type === 'entity.too.large') {
    const isPdfUpload = req.path.endsWith('/pdf');
    res.status(413).json(
      isPdfUpload
        ? { error: 'PDF_TOO_LARGE', message: 'El PDF pasa del tope de 15 MB. Súbelo más ligero.' }
        : { error: 'PAYLOAD_TOO_LARGE', message: 'El contenido de la petición es demasiado grande.' },
    );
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
