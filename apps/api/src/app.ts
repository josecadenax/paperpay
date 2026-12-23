import express from 'express';
import { corsMiddleware } from './middlewares/cors.middleware';
import { requireAuthor } from './middlewares/author-auth.middleware';
import { errorMiddleware } from './middlewares/error.middleware';
import { papersController } from './controllers/papers.controller';
import { authorsController } from './controllers/authors.controller';

const app = express();
app.use(corsMiddleware);
app.use(express.json());
app.use((req, _res, next) => {
  if (process.env.NODE_ENV !== 'test') console.log(`[HTTP] ${req.method} ${req.url}`);
  next();
});

app.get('/api/health', (req, res) => papersController.getHealth(req, res));
app.get('/api/papers', (req, res) => papersController.getPaperList(req, res));
app.post('/api/papers/:id/verify', (req, res) => papersController.verifyPaperByHash(req, res));
// PDF de un artículo de autor, solo con el token de acceso de su pago.
app.get('/api/papers/:id/pdf', (req, res) => papersController.getPaperPdf(req, res));
app.get('/api/papers/:id', (req, res) => papersController.getPaperById(req, res));
// Identidad del autor con reto SEP-10 (E5, #77).
app.post('/api/authors/challenge', (req, res) => authorsController.postChallenge(req, res));
app.post('/api/authors/session', (req, res) => authorsController.postSession(req, res));
// Artículos del autor (E1/E4): requieren sesión de autor (token con audiencia `author`).
app.post('/api/authors/articles', requireAuthor, (req, res) => authorsController.postArticle(req, res));
app.get('/api/authors/articles', requireAuthor, (req, res) => authorsController.getMyArticles(req, res));
// Ventas y ganancias del autor: solo pagos ligados a sus artículos (#92).
app.get('/api/authors/earnings', requireAuthor, (req, res) => authorsController.getMyEarnings(req, res));
app.get('/api/authors/earnings/sales', requireAuthor, (req, res) => authorsController.getMySales(req, res));
// Editar metadatos o borrar un artículo propio.
app.patch('/api/authors/articles/:id', requireAuthor, (req, res) => authorsController.patchArticle(req, res));
app.delete('/api/authors/articles/:id', requireAuthor, (req, res) => authorsController.deleteArticle(req, res));
// El contenido va como PDF crudo (application/pdf). `express.raw` lo deja en req.body como Buffer.
app.put(
  '/api/authors/articles/:id/pdf',
  requireAuthor,
  express.raw({ type: 'application/pdf', limit: '15mb' }),
  (req, res) => authorsController.putArticlePdf(req, res),
);
app.use((_req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Ruta no encontrada.' });
});
app.use(errorMiddleware);

export default app;
