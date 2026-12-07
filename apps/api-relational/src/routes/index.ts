import { Router } from "express";
import { CrudController } from "../controllers/CrudController.js";
import { entities, type EntityName } from "../repositories/entities.js";
import { CrudService } from "../services/CrudService.js";

export function createRoutes(service: CrudService) {
  const router = Router();
  router.get("/stats", async (_request, response) => { response.json(await service.stats()); });
  for (const name of ["departamentos", "disciplinas", "semestres"] as const) {
    router.get(`/${name}`, async (_request, response) => { response.json(await service.lookup(name)); });
  }
  for (const entity of Object.keys(entities) as EntityName[]) {
    const controller = new CrudController(service, entity);
    router.get(`/${entity}`, controller.list);
    router.post(`/${entity}`, controller.create);
    // Query keys address valid SQL keys that cannot be URL path segments ("", ".", "..").
    router.put(`/${entity}`, controller.update);
    router.delete(`/${entity}`, controller.delete);
    const item = entity === "leciona" ? "/leciona/:idTurma/:matProfessor" : `/${entity}/:id`;
    router.get(item, controller.find);
    router.put(item, controller.update);
    router.delete(item, controller.delete);
  }
  return router;
}
