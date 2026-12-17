import express from 'express';
import { corsMiddleware } from './middlewares/cors.middleware';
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
app.get('/api/papers/:id', (req, res) => papersController.getPaperById(req, res));
// Identidad del autor con reto SEP-10 (E5, #77).
app.post('/api/authors/challenge', (req, res) => authorsController.postChallenge(req, res));
app.post('/api/authors/session', (req, res) => authorsController.postSession(req, res));
app.use((_req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Ruta no encontrada.' });
});

export default app;
