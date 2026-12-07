import { Router } from 'express';
import { controller } from '../controllers/entityController.js';
import { definitions, type EntityName } from '../models/entities.js';

export const routes = Router();
for (const entity of Object.keys(definitions) as EntityName[]) {
  const actions = controller(entity);
  routes.get(`/${entity}`,actions.list);
  routes.put(`/${entity}`,actions.update);
  routes.delete(`/${entity}`,actions.remove);
  routes.get(`/${entity}/:id`,actions.get);
  routes.post(`/${entity}`,actions.create);
  routes.put(`/${entity}/:id`,actions.update);
  routes.delete(`/${entity}/:id`,actions.remove);
}
