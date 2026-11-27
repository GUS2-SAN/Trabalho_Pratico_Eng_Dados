import type { Request, Response } from 'express';
import type { EntityName } from '../models/entities.js';
import { service } from '../services/entityService.js';

export const controller = (entity: EntityName) => ({
  list: async (_req: Request,res: Response) => { res.json(await service.list(entity)); },
  get: async (req: Request,res: Response) => { res.json(await service.get(entity,req.params.id)); },
  create: async (req: Request,res: Response) => { res.status(201).json(await service.create(entity,req.body)); },
  update: async (req: Request,res: Response) => { res.json(await service.update(entity,req.params.id,req.body)); },
  remove: async (req: Request,res: Response) => { await service.remove(entity,req.params.id); res.status(204).end(); }
});
