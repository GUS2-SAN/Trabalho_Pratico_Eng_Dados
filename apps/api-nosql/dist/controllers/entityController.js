import { service } from '../services/entityService.js';
export const controller = (entity) => ({
    list: async (_req, res) => { res.json(await service.list(entity)); },
    get: async (req, res) => { res.json(await service.get(entity, req.params.id)); },
    create: async (req, res) => { res.status(201).json(await service.create(entity, req.body)); },
    update: async (req, res) => { res.json(await service.update(entity, req.params.id, req.body)); },
    remove: async (req, res) => { await service.remove(entity, req.params.id); res.status(204).end(); }
});
