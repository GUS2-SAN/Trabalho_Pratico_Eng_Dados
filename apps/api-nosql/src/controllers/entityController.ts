import type { Request, Response } from 'express';
import { definitions, type EntityName } from '../models/entities.js';
import { service } from '../services/entityService.js';

export const controller = (entity: EntityName) => ({
  list: async (req: Request,res: Response) => {
    const key = definitions[entity].key;
    res.json(Object.hasOwn(req.query,key) ? await service.get(entity,req.query[key]) : await service.list(entity));
  },
  get: async (req: Request,res: Response) => { res.json(await service.get(entity,req.params.id)); },
  create: async (req: Request,res: Response) => { res.status(201).json(await service.create(entity,req.body)); },
  update: async (req: Request,res: Response) => { res.json(await service.update(entity,req.params.id ?? req.query[definitions[entity].key],req.body)); },
  remove: async (req: Request,res: Response) => { await service.remove(entity,req.params.id ?? req.query[definitions[entity].key]); res.status(204).end(); }
});
