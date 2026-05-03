import { Router, type Request, type Response } from 'express';
import { body } from 'express-validator';
import { validateRequest } from '../validation';

type AssistantCommand = { action: string; target: string; content: string };

type AssistantResponse = {
  commands: AssistantCommand[];
  end: boolean;
};

export const llmRouter = Router();

llmRouter.post(
  '/analyze',
  [
    body('productType').isString().notEmpty().withMessage('productType is required'),
    body('paR2').isFloat().withMessage('paR2 must be a number'),
    body('pcBiasMean').isFloat().withMessage('pcBiasMean must be a number'),
    body('paSlope').isFloat().withMessage('paSlope must be a number'),
    body('pcSlope').isFloat().withMessage('pcSlope must be a number'),
    body('analysisScope').optional().isIn(['global', 'accuracy']).withMessage('analysisScope must be global or accuracy'),
    body('accuracySummary').optional().isString().withMessage('accuracySummary must be a string'),
  ],
  validateRequest,
  async (req: Request, res: Response) => {
    const apiKey = process.env.MISTRAL_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'MissingEnv', message: 'MISTRAL_API_KEY is not set' });
    }

    const productType = String(req.body.productType);
    const paR2 = Number(req.body.paR2);
    const pcBiasMean = Number(req.body.pcBiasMean);
    const paSlope = Number(req.body.paSlope);
    const pcSlope = Number(req.body.pcSlope);
    const analysisScope = String(req.body.analysisScope ?? 'global');
    const accuracySummary = typeof req.body.accuracySummary === 'string' ? req.body.accuracySummary : '';

    const prompt =
      analysisScope === 'accuracy'
        ? `Analyse les résultats d'exactitude suivants pour un produit de type ${productType} :\n` +
          `R² PA : ${paR2}\n` +
          `Biais moyen PC : ${pcBiasMean}%\n` +
          `Pente PA (a) : ${paSlope} vs Pente PC (a') : ${pcSlope}\n` +
          `Résumé exactitude Cas B :\n${accuracySummary || 'Aucun résumé détaillé fourni.'}\n\n` +
          `Rédige une conclusion technique courte centrée sur l'exactitude: niveau des recouvrements, dispersion (RSD), stabilité des moyennes par niveau et tout signal d'alerte.\n\n` +
          `Réponds STRICTEMENT au format JSON attendu par le schéma (commands/end).`
        : `Analyse les résultats suivants pour un produit de type ${productType} :\n` +
          `R² PA : ${paR2}\n` +
          `Biais Moyen PC : ${pcBiasMean}%\n` +
          `Pente PA (a) : ${paSlope} vs Pente PC (a') : ${pcSlope}\n` +
          `Rédige une conclusion technique courte expliquant si la matrice interfère et si la méthode est robuste.\n\n` +
          `Réponds STRICTEMENT au format JSON attendu par le schéma (commands/end).`;

    const payload = {
      model: 'mistral-large-latest',
      messages: [{ role: 'user', content: prompt }],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'command_response',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              commands: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    action: { type: 'string' },
                    target: { type: 'string' },
                    content: { type: 'string' },
                  },
                  required: ['action', 'target', 'content'],
                  additionalProperties: false,
                },
              },
              end: { type: 'boolean' },
            },
            required: ['commands', 'end'],
            additionalProperties: false,
          },
        },
      },
    };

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

    // In json_schema mode, content is typically a JSON string.
    if (typeof content === 'string') {
      try {
        const parsed = JSON.parse(content) as AssistantResponse;
        if (parsed && Array.isArray(parsed.commands) && typeof parsed.end === 'boolean') {
          return res.json(parsed);
        }
      } catch {
        // fallthrough
      }

      const fallback: AssistantResponse = {
        commands: [{ action: 'insight', target: 'conclusion', content }],
        end: true,
      };
      return res.json(fallback);
    }

    const fallback: AssistantResponse = {
      commands: [{ action: 'insight', target: 'conclusion', content: 'Réponse LLM indisponible.' }],
      end: true,
    };
    return res.json(fallback);
  },
);
