import { Router } from 'express';
import { body, param } from 'express-validator';
import { prisma } from '../prisma';
import { validateRequest } from '../validation';

export const productsRouter = Router();

productsRouter.get('/', async (_req, res) => {
  const products = await prisma.product.findMany({
    orderBy: { name: 'asc' },
    include: { template: true },
  });

  return res.json(products);
});

productsRouter.get(
  '/:id',
  [param('id').isUUID().withMessage('id must be a UUID')],
  validateRequest,
  async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { template: true },
    });

    if (!product) return res.status(404).json({ error: 'NotFound' });
    return res.json(product);
  },
);

productsRouter.post(
  '/',
  [
    body('name').isString().notEmpty().withMessage('name is required'),
    body('description').optional().isString(),
    body('type').isString().notEmpty().withMessage('type is required'),
  ],
  validateRequest,
  async (req, res) => {
    const { name, description, type } = req.body as {
      name: string;
      description?: string;
      type: string;
    };

    const product = await prisma.product.create({
      data: { name, description, type },
    });

    return res.status(201).json(product);
  },
);

productsRouter.put(
  '/:id',
  [
    param('id').isUUID().withMessage('id must be a UUID'),
    body('name').optional().isString().notEmpty(),
    body('description').optional().isString(),
    body('type').optional().isString().notEmpty(),
  ],
  validateRequest,
  async (req, res) => {
    const { name, description, type } = req.body as {
      name?: string;
      description?: string;
      type?: string;
    };

    try {
      const product = await prisma.product.update({
        where: { id: req.params.id },
        data: { name, description, type },
      });
      return res.json(product);
    } catch {
      return res.status(404).json({ error: 'NotFound' });
    }
  },
);

productsRouter.delete(
  '/:id',
  [param('id').isUUID().withMessage('id must be a UUID')],
  validateRequest,
  async (req, res) => {
    try {
      await prisma.product.delete({ where: { id: req.params.id } });
      return res.status(204).send();
    } catch {
      return res.status(404).json({ error: 'NotFound' });
    }
  },
);
