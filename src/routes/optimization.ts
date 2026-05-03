import { Router, type Request, type Response } from 'express';
import { body } from 'express-validator';
import { validateRequest } from '../validation';
import { prisma } from '../prisma';

type AssistantCommand = { action: string; target: string; content: string };

type AssistantResponse = {
  commands: AssistantCommand[];
  end: boolean;
};

type OptimizationProposal = {
  linearitySettings_optimized: boolean;
  linearitySettings_risk: string;
  linearitySettings?: Array<{ level: number; rep: number }>;
  accuracySettings_optimized: boolean;
  accuracySettings_risk: string;
  accuracySettings?: Array<{ level: number; rep: number }>;
  preferredMethod: 'CAS_A' | 'CAS_B';
  explication: string;
};

export const optimizationRouter = Router();

// Helper to save conversation message
async function saveConversationMessage(
  productId: string | null,
  role: 'user' | 'assistant',
  content: string,
  proposalData?: Partial<OptimizationProposal> & { proposalState?: string }
) {
  const data: any = {
    role,
    content,
    proposalState: proposalData?.proposalState,
    linearitySettings_optimized: proposalData?.linearitySettings_optimized,
    linearitySettings_risk: proposalData?.linearitySettings_risk,
    accuracySettings_optimized: proposalData?.accuracySettings_optimized,
    accuracySettings_risk: proposalData?.accuracySettings_risk,
    preferredMethod: proposalData?.preferredMethod,
    explication: proposalData?.explication,
  };

  if (productId !== null) {
    data.productId = productId;
  } else {
    data.productId = null;
  }

  return prisma.conversationMessage.create({
    data,
  });
}

// Helper to compute product metrics
async function computeProductMetrics(productId: string) {
  const tests = await prisma.validationTest.findMany({
    where: { productId },
    include: { entries: true, levelConcentrations: true },
  });

  if (tests.length === 0) {
    return null;
  }

  const allEntries = tests.flatMap((t) => t.entries);
  const allRecoveries: number[] = [];

  for (const test of tests) {
    const accuracyEntries = test.entries.filter((e) => e.type === 'ACCURACY_CAS_B');
    for (const entry of accuracyEntries) {
      const pe = entry.peWeight ?? 0;
      const purity = test.purityPercent ?? 0;
      const flask = test.volumetricFlaskVolume ?? 0;
      const dilution = test.additionalDilutionFactor ?? 0;

      if (pe > 0 && purity > 0 && flask > 0 && dilution > 0) {
        const xi = (pe * (purity / 100)) / flask * dilution;
        const ss = test.standardSignal ?? 0;
        const cs = test.standardConc ?? 0;

        if (ss > 0 && cs > 0) {
          const calcConc = (entry.signalYi / ss) * cs;
          const recovery = (calcConc / xi) * 100;
          if (Number.isFinite(recovery)) {
            allRecoveries.push(recovery);
          }
        }
      }
    }
  }

  const paEntries = allEntries.filter((e) => e.type === 'PA');
  const pcEntries = allEntries.filter((e) => e.type === 'PLACEBO_SPIKED');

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

  // Compute metrics
  const recoveryMean = mean(allRecoveries);
  const recoverySd = stdev(allRecoveries);
  const recoveryRsd = (recoverySd / recoveryMean) * 100;
  const paRsdList = paEntries.map((e) => e.signalYi).filter((v) => v > 0);
  const pcRsdList = pcEntries.map((e) => e.signalYi).filter((v) => v > 0);

  const paRsd = rsdPercent(paRsdList);
  const pcRsd = rsdPercent(pcRsdList);

  // Cpk calculation (simplified)
  const lowerLimit = 98;
  const upperLimit = 102;
  const cpk = Math.min(
    (recoveryMean - lowerLimit) / (3 * recoverySd),
    (upperLimit - recoveryMean) / (3 * recoverySd),
  );

  // Success rate
  const totalTests = tests.length;
  const successfulTests = tests.filter(
    (t) =>
      Math.abs(
        (t.entries.filter((e) => e.type === 'ACCURACY_CAS_B').length > 0 ? recoveryMean : 100) - 100,
      ) <= 2,
  ).length;
  const successRate = (successfulTests / totalTests) * 100;

  return {
    totalTests,
    recoveryMean,
    recoverySd,
    recoveryRsd,
    cpk: Number.isFinite(cpk) ? cpk : NaN,
    successRate,
    paRsd: Number.isFinite(paRsd) ? paRsd : NaN,
    pcRsd: Number.isFinite(pcRsd) ? pcRsd : NaN,
    allRecoveries,
  };
}

optimizationRouter.post(
  '/optimize',
  [
    body('productId').isString().notEmpty().withMessage('productId is required'),
    body('history').optional().isArray(),
  ],
  validateRequest,
  async (req: Request, res: Response) => {
    const apiKey = process.env.MISTRAL_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'MissingEnv', message: 'MISTRAL_API_KEY is not set' });
    }

    const productId = String(req.body.productId);
    const history = Array.isArray(req.body.history) ? req.body.history : [];

    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { template: true },
    });

    if (!product) {
      return res.status(404).json({ error: 'ProductNotFound' });
    }

    const userMessage = req.body.userMessage ? String(req.body.userMessage) : `Optimiser ${product.name}`;

    // Save user message
    if (userMessage) {
      await saveConversationMessage(productId, 'user', userMessage);
    }

    const metrics = await computeProductMetrics(productId);
    if (!metrics) {
      return res.status(400).json({ error: 'InsufficientData', message: 'Pas assez de données pour ce produit' });
    }

    const templateInfo = product.template
      ? `Template actuel:
- Méthode préférée: ${product.template.preferredMethod}
- Config Linéarité: ${JSON.stringify(product.template.linearitySettings)}
- Config Exactitude: ${JSON.stringify(product.template.accuracySettings)}`
      : 'Aucun template défini.';

    const historyContext =
      history.length > 0
        ? `\nHistorique de conversation:\n${history
            .map((msg: any) => `${msg.role}: ${msg.content}`)
            .join('\n')}`
        : '';

    const userContext = userMessage ? `L'utilisateur a dit: "${userMessage}".` : '';

    const prompt = `Tu es un expert en validation de méthodes analytiques. Analyse les performances du produit "${product.name}" (type: ${product.type}. Ca pourrait influencer la strictitude des recommandations d'optimisation. creme plus strict que comprimé par ex possiblement, a toi de voir) et propose des optimisations si nécessaire.
${userContext}
${templateInfo}

**Données de performance:**
- Taux de succès: ${metrics.successRate.toFixed(2)}%
- Recouvrement moyen (Cas B): ${metrics.recoveryMean.toFixed(2)}%
- RSD des recouvrements: ${metrics.recoveryRsd.toFixed(2)}%
- Cpk: ${metrics.cpk.toFixed(2)}
- Nombre de tests: ${metrics.totalTests}
- RSD PA: ${metrics.paRsd.toFixed(2)}%
- RSD PC: ${metrics.pcRsd.toFixed(2)}%
${historyContext}

**IMPORTANT:** 
- Le but final est d'optimiser les couts et les ressources tout en respectant les exigences réglementaires et la rigueur scientifique.
- Ne propose des optimisations que si tu es absolument certain que c'est nécessaire et bénéfique.
- Les optimisations doivent être conservatrices et basées sur des données solides.
- Si tout fonctionne bien (RSD < 2%, Cpk > 1.33, succès > 95%), ne propose aucune modification.
- Recommande si approprié un changement de méthode (CAS_A [Standardisation Interne / Auto-étalonnage- On utilise le signal du principe actif issu de la linéarité pour calculer l'exactitude. On vérifie si la droite de réponse machine peut servir de référence directe.] vers CAS_B [Standardisation Externe / Témoin externe) On utilise un étalon (standard) pesé séparément et injecté en parallèle de l'échantillon. C'est la méthode de comparaison directe "échantillon vs témoin".] pour plus de rigueur, ou inversement pour simplifier).
- Ne parle pas de CAS A ET CAS B seuls comme si le chimiste va comprendre, mais explique brièvement ce que chaque méthode implique et pourquoi tu recommandes un changement ou pas.
- Le champ explication DOIT justifier de façon explicite chaque autre champ de sortie, y compris les cas où *_optimized = false.
- Le champ explication DOIT inclure des justifications scientifiques (statistiques et métrologiques) et réglementaires.
- Le champ explication DOIT mentionner explicitement la conformité et l'alignement avec ICH Q2 (R2) et ICH Q14.

Réponds STRICTEMENT au format JSON attendu par le schéma.`;

    const payload = {
      model: 'mistral-large-latest',
      messages: [{ role: 'user', content: prompt }],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'optimization_proposal',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              linearitySettings_optimized: { type: 'boolean' },
              linearitySettings_risk: { type: 'string', enum: ['low', 'medium', 'high'] },
              linearitySettings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    level: { type: 'number' },
                    rep: { type: 'number' },
                  },
                  required: ['level', 'rep'],
                  additionalProperties: false,
                },
              },
              accuracySettings_optimized: { type: 'boolean' },
              accuracySettings_risk: { type: 'string', enum: ['low', 'medium', 'high'] },
              accuracySettings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    level: { type: 'number' },
                    rep: { type: 'number' },
                  },
                  required: ['level', 'rep'],
                  additionalProperties: false,
                },
              },
              preferredMethod: { type: 'string', enum: ['CAS_A', 'CAS_B'] },
              explication: { type: 'string' },
            },
            required: [
              'linearitySettings_optimized',
              'linearitySettings_risk',
              'accuracySettings_optimized',
              'accuracySettings_risk',
              'preferredMethod',
              'explication',
            ],
            additionalProperties: false,
          },
        },
      },
    };

    try {
      const upstream = await fetch('https://api.mistral.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        return res.status(502).json({ error: 'UpstreamError', status: upstream.status, message: text });
      }

      const data = (await upstream.json()) as any;
      const content = data?.choices?.[0]?.message?.content;

      if (typeof content === 'string') {
        try {
          const parsed = JSON.parse(content) as OptimizationProposal;
          const proposal: OptimizationProposal = {
            linearitySettings_optimized: parsed.linearitySettings_optimized,
            linearitySettings_risk: parsed.linearitySettings_risk,
            linearitySettings: parsed.linearitySettings,
            accuracySettings_optimized: parsed.accuracySettings_optimized,
            accuracySettings_risk: parsed.accuracySettings_risk,
            accuracySettings: parsed.accuracySettings,
            preferredMethod: parsed.preferredMethod,
            explication: parsed.explication,
          };

          // Save assistant response
          await saveConversationMessage(productId, 'assistant', proposal.explication, {
            ...proposal,
            proposalState: 'pending',
          });

          return res.json(proposal);
        } catch {
          // fallthrough
        }
      }

      const method = (product.template?.preferredMethod ?? 'CAS_A') as 'CAS_A' | 'CAS_B';
      const fallback: OptimizationProposal = {
        linearitySettings_optimized: false,
        linearitySettings_risk: 'low',
        accuracySettings_optimized: false,
        accuracySettings_risk: 'low',
        preferredMethod: method,
        explication: 'Aucune optimisation recommandée à ce stade.',
      };

      // Save assistant response
      await saveConversationMessage(productId, 'assistant', fallback.explication, {
        ...fallback,
        proposalState: 'pending',
      });

      return res.json(fallback);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return res.status(500).json({ error: 'InternalError', message: msg });
    }
  },
);

optimizationRouter.post(
  '/ask',
  [
    body('query').isString().notEmpty().withMessage('query is required'),
  ],
  validateRequest,
  async (req: Request, res: Response) => {
    const apiKey = process.env.MISTRAL_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'MissingEnv' });
    }

    const query = String(req.body.query);
    const productId = null;

    // Ask history is global and scoped to productId = null
    await saveConversationMessage(productId, 'user', query);

    // Fetch all products and their metrics
    const products = await prisma.product.findMany();
    const productContexts: string[] = [];

    for (const product of products) {
      const metrics = await computeProductMetrics(product.id);
      if (metrics) {
        productContexts.push(
          `${product.name} (${product.type}): ${metrics.successRate.toFixed(2)}% succès, RSD=${metrics.recoveryRsd.toFixed(2)}%`,
        );
      }
    }

    const prompt = `Tu es un expert en validation de méthodes analytiques. Voici le contexte des produits:

${productContexts.join('\n')}

Réponse à la question de l'utilisateur:
${query}

Sois technique mais accessible. mais ne repond qu'a ce que demande le user, et ne fais pas de recommandations d'optimisation si ce n'est pas demandé explicitement.`;

    const payload = {
      model: 'mistral-large-latest',
      messages: [{ role: 'user', content: prompt }],
    };

    try {
      const upstream = await fetch('https://api.mistral.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!upstream.ok) {
        return res.status(502).json({ error: 'UpstreamError' });
      }

      const data = (await upstream.json()) as any;
      const responseText = data?.choices?.[0]?.message?.content ?? 'Pas de réponse.';

      await saveConversationMessage(productId, 'assistant', responseText);

      return res.json({ message: responseText });
    } catch (e: unknown) {
      return res.status(500).json({ error: 'InternalError' });
    }
  },
);

// GET endpoint to retrieve conversation history for a product
optimizationRouter.get(
  '/history/:productId',
  async (req: Request, res: Response) => {
    const productId = String(req.params.productId);

    const messages = await prisma.conversationMessage.findMany({
      where: { productId },
      orderBy: { createdAt: 'asc' },
    });

    // Transform database messages to frontend format
    const formattedMessages = messages.map((msg) => ({
      id: msg.id,
      role: msg.role as 'user' | 'assistant',
      content: msg.content,
      timestamp: msg.createdAt.toISOString(),
      proposalState: msg.proposalState as any,
      optimizationData: msg.linearitySettings_optimized
        ? {
            linearitySettings_optimized: msg.linearitySettings_optimized,
            linearitySettings_risk: msg.linearitySettings_risk,
            accuracySettings_optimized: msg.accuracySettings_optimized,
            accuracySettings_risk: msg.accuracySettings_risk,
            preferredMethod: msg.preferredMethod,
            explication: msg.explication,
          }
        : undefined,
    }));

    return res.json(formattedMessages);
  },
);

// GET endpoint to retrieve Ask history (global: productId = null)
optimizationRouter.get(
  '/history/ask',
  async (_req: Request, res: Response) => {
    const messages = await prisma.$queryRaw<Array<{
      id: string;
      role: string;
      content: string;
      createdAt: Date;
      proposalState: string | null;
      linearitySettings_optimized: boolean | null;
      linearitySettings_risk: string | null;
      accuracySettings_optimized: boolean | null;
      accuracySettings_risk: string | null;
      preferredMethod: string | null;
      explication: string | null;
    }>>`SELECT
        id,
        role,
        content,
        createdAt,
        proposalState,
        linearitySettings_optimized,
        linearitySettings_risk,
        accuracySettings_optimized,
        accuracySettings_risk,
        preferredMethod,
        explication
      FROM ConversationMessage
      WHERE productId IS NULL
      ORDER BY createdAt ASC`;

    const formattedMessages = messages.map((msg) => ({
      id: msg.id,
      role: msg.role as 'user' | 'assistant',
      content: msg.content,
      timestamp: msg.createdAt.toISOString(),
      proposalState: msg.proposalState as any,
      optimizationData: msg.linearitySettings_optimized
        ? {
            linearitySettings_optimized: msg.linearitySettings_optimized,
            linearitySettings_risk: msg.linearitySettings_risk,
            accuracySettings_optimized: msg.accuracySettings_optimized,
            accuracySettings_risk: msg.accuracySettings_risk,
            preferredMethod: msg.preferredMethod,
            explication: msg.explication,
          }
        : undefined,
    }));

    return res.json(formattedMessages);
  },
);

optimizationRouter.post(
  '/apply-optimization',
  [
    body('productId').isString().notEmpty(),
    body('optimization').isObject(),
  ],
  validateRequest,
  async (req: Request, res: Response) => {
    const productId = String(req.body.productId);
    const optimization = req.body.optimization as OptimizationProposal;

    // For now, just return success. In a real scenario, you'd update the product template.
    return res.json({
      success: true,
      message: 'Optimisation appliquée (simulation)',
    });
  },
);
