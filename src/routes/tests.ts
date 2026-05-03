import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { prisma } from '../prisma';
import { validateRequest } from '../validation';
import type { EntryType } from '@prisma/client';

export const testsRouter = Router();

testsRouter.get(
  '/',
  [query('productId').optional().isUUID().withMessage('productId must be a UUID')],
  validateRequest,
  async (req, res) => {
    const productId = typeof req.query.productId === 'string' ? req.query.productId : undefined;

    const tests = await prisma.validationTest.findMany({
      where: productId ? { productId } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        product: { select: { id: true, name: true, type: true } },
      },
    });

    return res.json(tests);
  },
);

testsRouter.get(
  '/:id',
  [param('id').isUUID().withMessage('id must be a UUID')],
  validateRequest,
  async (req, res) => {
    const test = await prisma.validationTest.findUnique({
      where: { id: req.params.id },
      include: {
        product: { select: { id: true, name: true, type: true } },
        entries: { orderBy: [{ type: 'asc' }, { levelPercentage: 'asc' }, { repetitionIndex: 'asc' }] },
        levelConcentrations: { orderBy: [{ type: 'asc' }, { levelPercentage: 'asc' }] },
      },
    });

    if (!test) return res.status(404).json({ error: 'NotFound' });
    return res.json(test);
  },
);

testsRouter.get(
  '/products/:productId/last-metadata',
  [param('productId').isUUID().withMessage('productId must be a UUID')],
  validateRequest,
  async (req, res) => {
    const last = await prisma.validationTest.findFirst({
      where: { productId: req.params.productId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        analystName: true,
        labTemperature: true,
        labHumidity: true,
        createdAt: true,
      },
    });

    return res.json(last);
  },
);

testsRouter.get(
  '/products/:productId/trends',
  [param('productId').isUUID().withMessage('productId must be a UUID')],
  validateRequest,
  async (req, res) => {
    const productId = req.params.productId;

    // Get 6 latest tests
    const tests = await prisma.validationTest.findMany({
      where: { productId },
      orderBy: { createdAt: 'desc' },
      take: 6,
      include: {
        entries: true,
        levelConcentrations: true,
      },
    });

    if (tests.length === 0) {
      return res.json({
        totalTests: 0,
        trends: [],
        summaryStats: { avgPaSlope: NaN, avgPcSlope: NaN, avgBias: NaN, avgRsd: NaN },
      });
    }

    // Helper functions
    const mean = (arr: number[]) => {
      if (arr.length === 0) return NaN;
      return arr.reduce((s, v) => s + v, 0) / arr.length;
    };

    const stdev = (arr: number[]) => {
      if (arr.length < 2) return NaN;
      const m = mean(arr);
      const sum = arr.reduce((s, v) => s + (v - m) * (v - m), 0);
      return Math.sqrt(sum / (arr.length - 1));
    };

    const rsdPercent = (arr: number[]) => {
      const m = mean(arr);
      const sd = stdev(arr);
      if (!Number.isFinite(m) || !Number.isFinite(sd) || m === 0) return NaN;
      return (sd / m) * 100;
    };

    const regressionSlope = (entries: any[], type: EntryType, levelConcs: any[]) => {
      const filtered = entries.filter((e) => e.type === type);
      if (filtered.length === 0) return NaN;

      const concMap = new Map<string, number>();
      for (const lc of levelConcs) {
        if (lc.type === type) {
          concMap.set(String(lc.levelPercentage), lc.realConcentration);
        }
      }

      const points: { x: number; y: number }[] = [];
      for (const e of filtered) {
        const conc = concMap.get(String(e.levelPercentage)) ?? 0;
        if (conc > 0) {
          points.push({ x: conc, y: e.signalYi });
        }
      }

      if (points.length < 2) return NaN;

      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const xBar = mean(xs);
      const yBar = mean(ys);

      let sxx = 0;
      let sxy = 0;
      for (const p of points) {
        const dx = p.x - xBar;
        sxx += dx * dx;
        sxy += dx * (p.y - yBar);
      }

      return sxx === 0 ? NaN : sxy / sxx;
    };

    // Calculate trends for each test
    const trends = tests.reverse().map((test) => {
      const paSlope = regressionSlope(test.entries, 'PA' as EntryType, test.levelConcentrations);
      const pcSlope = regressionSlope(test.entries, 'PLACEBO_SPIKED' as EntryType, test.levelConcentrations);

      const pcEntries = test.entries.filter((e) => e.type === 'PLACEBO_SPIKED');
      const paEntries = test.entries.filter((e) => e.type === 'PA');

      const pcSignals = pcEntries.map((e) => e.signalYi);
      const paSignals = paEntries.map((e) => e.signalYi);

      const pcRsd = rsdPercent(pcSignals);
      const paRsd = rsdPercent(paSignals);

      // Bias moyen (simplified: take mean of signal ratios)
      let bias = NaN;
      if (paEntries.length > 0 && pcEntries.length > 0) {
        const paAvg = mean(paSignals);
        const pcAvg = mean(pcSignals);
        bias = ((pcAvg - paAvg) / paAvg) * 100;
      }

      return {
        testId: test.id,
        createdAt: test.createdAt,
        paSlope: Number.isFinite(paSlope) ? Math.round(paSlope * 100) / 100 : NaN,
        pcSlope: Number.isFinite(pcSlope) ? Math.round(pcSlope * 100) / 100 : NaN,
        bias: Number.isFinite(bias) ? Math.round(bias * 100) / 100 : NaN,
        rsd: Number.isFinite(paRsd) ? Math.round(paRsd * 100) / 100 : NaN,
      };
    });

    // Summary stats
    const allPaSlopes = trends.filter((t) => Number.isFinite(t.paSlope)).map((t) => t.paSlope);
    const allPcSlopes = trends.filter((t) => Number.isFinite(t.pcSlope)).map((t) => t.pcSlope);
    const allBias = trends.filter((t) => Number.isFinite(t.bias)).map((t) => t.bias);
    const allRsd = trends.filter((t) => Number.isFinite(t.rsd)).map((t) => t.rsd);

    return res.json({
      totalTests: trends.length,
      trends,
      summaryStats: {
        avgPaSlope: allPaSlopes.length > 0 ? Math.round(mean(allPaSlopes) * 100) / 100 : NaN,
        avgPcSlope: allPcSlopes.length > 0 ? Math.round(mean(allPcSlopes) * 100) / 100 : NaN,
        avgBias: allBias.length > 0 ? Math.round(mean(allBias) * 100) / 100 : NaN,
        avgRsd: allRsd.length > 0 ? Math.round(mean(allRsd) * 100) / 100 : NaN,
      },
    });
  },
);

testsRouter.post(
  '/',
  [
    body('productId').isUUID().withMessage('productId must be a UUID'),
    body('analystName').isString().notEmpty().withMessage('analystName is required'),
    body('standardSignal').optional().isFloat({ gt: 0 }).withMessage('standardSignal must be a positive number'),
    body('standardConc').optional().isFloat({ gt: 0 }).withMessage('standardConc must be a positive number'),
    body('purityPercent').optional().isFloat({ gt: 0, lt: 1000 }).withMessage('purityPercent must be a positive number'),
    body('volumetricFlaskVolume').optional().isFloat({ gt: 0 }).withMessage('volumetricFlaskVolume must be a positive number'),
    body('additionalDilutionFactor').optional().isFloat({ gt: 0 }).withMessage('additionalDilutionFactor must be a positive number'),
    body('labTemperature').optional().isFloat({ gt: 0 }).withMessage('labTemperature must be a positive number'),
    body('labHumidity').optional().isFloat({ gt: 0 }).withMessage('labHumidity must be a positive number'),

    body('levelConcentrations').isArray({ min: 1 }).withMessage('levelConcentrations must be a non-empty array'),
    body('levelConcentrations.*.type')
      .isIn(['PA', 'PLACEBO_SPIKED', 'ACCURACY_CAS_B'])
      .withMessage('type must be PA, PLACEBO_SPIKED or ACCURACY_CAS_B'),
    body('levelConcentrations.*.levelPercentage').isFloat({ gt: 0 }).withMessage('levelPercentage must be a positive number'),
    body('levelConcentrations.*.realConcentration').isFloat({ gt: 0 }).withMessage('realConcentration must be a positive number'),

    body('entries').isArray({ min: 1 }).withMessage('entries must be a non-empty array'),
    body('entries.*.type')
      .isIn(['PA', 'PLACEBO_SPIKED', 'ACCURACY_CAS_B'])
      .withMessage('type must be PA, PLACEBO_SPIKED or ACCURACY_CAS_B'),
    body('entries.*.levelPercentage').isFloat({ gt: 0 }).withMessage('levelPercentage must be a positive number'),
    body('entries.*.repetitionIndex').isInt({ gt: 0 }).withMessage('repetitionIndex must be a positive integer'),
    body('entries.*.peWeight').optional().isFloat({ gt: 0 }).withMessage('peWeight must be a positive number'),
    body('entries.*.signalYi').isFloat({ gt: 0 }).withMessage('signalYi must be a positive number'),
  ],
  validateRequest,
  async (req, res) => {
    const productId = req.body.productId as string;
    const analystName = req.body.analystName as string;
    const standardSignal = req.body.standardSignal !== undefined ? Number(req.body.standardSignal) : undefined;
    const standardConc = req.body.standardConc !== undefined ? Number(req.body.standardConc) : undefined;
    const purityPercent = req.body.purityPercent !== undefined ? Number(req.body.purityPercent) : undefined;
    const volumetricFlaskVolume = req.body.volumetricFlaskVolume !== undefined ? Number(req.body.volumetricFlaskVolume) : undefined;
    const additionalDilutionFactor = req.body.additionalDilutionFactor !== undefined ? Number(req.body.additionalDilutionFactor) : undefined;
    const labTemperature = req.body.labTemperature !== undefined ? Number(req.body.labTemperature) : undefined;
    const labHumidity = req.body.labHumidity !== undefined ? Number(req.body.labHumidity) : undefined;

    const levelConcentrations = (req.body.levelConcentrations as any[]).map((e) => ({
      type: e.type as EntryType,
      levelPercentage: Number(e.levelPercentage),
      realConcentration: Number(e.realConcentration),
    }));

    const entries = (req.body.entries as any[]).map((e) => ({
      type: e.type as EntryType,
      levelPercentage: Number(e.levelPercentage),
      repetitionIndex: Number(e.repetitionIndex),
      peWeight: e.peWeight !== undefined ? Number(e.peWeight) : undefined,
      signalYi: Number(e.signalYi),
    }));

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) return res.status(404).json({ error: 'ProductNotFound' });

    const created = await prisma.$transaction(async (tx) => {
      const test = await tx.validationTest.create({
        data: {
          productId,
          analystName,
          standardSignal,
          standardConc,
          purityPercent,
          volumetricFlaskVolume,
          additionalDilutionFactor,
          labTemperature,
          labHumidity,
          levelConcentrations: {
            create: levelConcentrations,
          },
          entries: {
            create: entries,
          },
        },
        include: { entries: true, levelConcentrations: true },
      });

      return test;
    });

    return res.status(201).json(created);
  },
);
