import type { Request, Response, NextFunction } from 'express';
import { validationResult } from 'express-validator';

export function validateRequest(req: Request, res: Response, next: NextFunction) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  return res.status(400).json({
    error: 'ValidationError',
    details: result.array().map((e) => ({
      path: e.type === 'field' ? e.path : undefined,
      msg: e.msg,
    })),
  });
}
