import { Router } from 'express';
import { body, param } from 'express-validator';
import { prisma } from '../prisma';
import { validateRequest } from '../validation';

type TemplateLevel = { percentage: number; reps: number };

function parseSettings(raw: unknown): TemplateLevel[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l) => ({
      percentage: Number((l as any).percentage),
      reps: Number((l as any).reps),
    }))
    .filter((l) => Number.isFinite(l.percentage) && l.percentage > 0 && Number.isInteger(l.reps) && l.reps > 0);
}

export const templatesRouter = Router();

templatesRouter.get('/', async (_req, res) => {
  const templates = await prisma.testMethodTemplate.findMany({
    include: { product: true },
    orderBy: { product: { name: 'asc' } },
  });
  return res.json(templates);
});

templatesRouter.get(
  '/:id',
  [param('id').isUUID().withMessage('id must be a UUID')],
  validateRequest,
  async (req, res) => {
    const template = await prisma.testMethodTemplate.findUnique({
      where: { id: req.params.id },
      include: { product: true },
    });

    if (!template) return res.status(404).json({ error: 'NotFound' });
    return res.json(template);
  },
);

templatesRouter.get(
  '/by-product/:productId',
  [param('productId').isUUID().withMessage('productId must be a UUID')],
  validateRequest,
  async (req, res) => {
    const template = await prisma.testMethodTemplate.findUnique({
      where: { productId: req.params.productId },
    });

    if (!template) return res.status(404).json({ error: 'NotFound' });
    return res.json(template);
  },
);

templatesRouter.post(
  '/by-product/:productId',
  [
    param('productId').isUUID().withMessage('productId must be a UUID'),
    body('linearitySettings').optional().isArray({ min: 1 }).withMessage('linearitySettings must be a non-empty array'),
    body('linearitySettings.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('linearitySettings.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),

    body('accuracySettings').optional().isArray({ min: 1 }).withMessage('accuracySettings must be a non-empty array'),
    body('accuracySettings.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('accuracySettings.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),

    body('preferredMethod').optional().isIn(['CAS_A', 'CAS_B']).withMessage('preferredMethod must be CAS_A or CAS_B'),

    // Backward compatibility
    body('levels').optional().isArray({ min: 1 }).withMessage('levels must be a non-empty array'),
    body('levels.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('levels.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),
  ],
  validateRequest,
  async (req, res) => {
    const productId = req.params.productId;
    const rawLinearity = req.body.linearitySettings ?? req.body.levels;
    const rawAccuracy = req.body.accuracySettings ?? req.body.levels ?? req.body.linearitySettings;
    const linearitySettings = parseSettings(rawLinearity);
    const accuracySettings = parseSettings(rawAccuracy);
    const preferredMethod = (req.body.preferredMethod as string | undefined) ?? 'CAS_A';

    if (linearitySettings.length === 0) {
      return res.status(400).json({ error: 'InvalidTemplate', message: 'linearitySettings is required' });
    }
    if (accuracySettings.length === 0) {
      return res.status(400).json({ error: 'InvalidTemplate', message: 'accuracySettings is required' });
    }

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) return res.status(404).json({ error: 'ProductNotFound' });

    const template = await prisma.testMethodTemplate.upsert({
      where: { productId },
      update: { linearitySettings, accuracySettings, preferredMethod },
      create: { productId, linearitySettings, accuracySettings, preferredMethod },
    });

    return res.status(201).json(template);
  },
);

templatesRouter.put(
  '/:id',
  [
    param('id').isUUID().withMessage('id must be a UUID'),
    body('linearitySettings').optional().isArray({ min: 1 }).withMessage('linearitySettings must be a non-empty array'),
    body('linearitySettings.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('linearitySettings.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),

    body('accuracySettings').optional().isArray({ min: 1 }).withMessage('accuracySettings must be a non-empty array'),
    body('accuracySettings.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('accuracySettings.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),

    body('preferredMethod').optional().isIn(['CAS_A', 'CAS_B']).withMessage('preferredMethod must be CAS_A or CAS_B'),

    // Backward compatibility
    body('levels').optional().isArray({ min: 1 }).withMessage('levels must be a non-empty array'),
    body('levels.*.percentage').optional().isFloat({ gt: 0 }).withMessage('percentage must be a positive number'),
    body('levels.*.reps').optional().isInt({ gt: 0 }).withMessage('reps must be a positive integer'),
  ],
  validateRequest,
  async (req, res) => {
    const rawLinearity = req.body.linearitySettings ?? req.body.levels;
    const rawAccuracy = req.body.accuracySettings ?? req.body.levels ?? req.body.linearitySettings;
    const linearitySettings = rawLinearity !== undefined ? parseSettings(rawLinearity) : undefined;
    const accuracySettings = rawAccuracy !== undefined ? parseSettings(rawAccuracy) : undefined;
    const preferredMethod = (req.body.preferredMethod as string | undefined) ?? undefined;

    if (linearitySettings && linearitySettings.length === 0) {
      return res.status(400).json({ error: 'InvalidTemplate', message: 'linearitySettings is invalid' });
    }
    if (accuracySettings && accuracySettings.length === 0) {
      return res.status(400).json({ error: 'InvalidTemplate', message: 'accuracySettings is invalid' });
    }

    try {
      const template = await prisma.testMethodTemplate.update({
        where: { id: req.params.id },
        data: {
          ...(linearitySettings ? { linearitySettings } : {}),
          ...(accuracySettings ? { accuracySettings } : {}),
          ...(preferredMethod ? { preferredMethod } : {}),
        },
      });
      return res.json(template);
    } catch {
      return res.status(404).json({ error: 'NotFound' });
    }
  },
);

templatesRouter.delete(
  '/:id',
  [param('id').isUUID().withMessage('id must be a UUID')],
  validateRequest,
  async (req, res) => {
    try {
      await prisma.testMethodTemplate.delete({ where: { id: req.params.id } });
      return res.status(204).send();
    } catch {
      return res.status(404).json({ error: 'NotFound' });
    }
  },
);
