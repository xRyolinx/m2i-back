import express from 'express';
import { productsRouter } from './routes/products';
import { templatesRouter } from './routes/templates';
import { testsRouter } from './routes/tests';
import { llmRouter } from './routes/llm';
import { optimizationRouter } from './routes/optimization';

const app = express();

app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/products', productsRouter);
app.use('/api/templates', templatesRouter);
app.use('/api/tests', testsRouter);
app.use('/api/llm', llmRouter);
app.use('/api', optimizationRouter);

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`ValidAI server listening on http://localhost:${port}`);
});
