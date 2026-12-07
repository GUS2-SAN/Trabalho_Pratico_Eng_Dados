import type { Request, Response } from "express";
import { CrudService } from "../services/CrudService.js";
import { entities, type EntityName } from "../repositories/entities.js";

export class CrudController {
  constructor(private service: CrudService, private entity: EntityName) {}
  private keys(request: Request) {
    if (!Object.hasOwn(request.params, "id") && !Object.hasOwn(request.params, "idTurma")) {
      return entities[this.entity].keys.map(key => request.query[key]);
    }
    return this.entity === "leciona"
      ? [request.params.idTurma, request.params.matProfessor] : [request.params.id];
  }
  list = async (request: Request, response: Response) => {
    const byKey = entities[this.entity].keys.some(key => Object.hasOwn(request.query, key));
    response.json(byKey ? await this.service.find(this.entity, this.keys(request)) : await this.service.list(this.entity));
  };
  find = async (request: Request, response: Response) => { response.json(await this.service.find(this.entity, this.keys(request))); };
  create = async (request: Request, response: Response) => { response.status(201).json(await this.service.create(this.entity, request.body)); };
  update = async (request: Request, response: Response) => { response.json(await this.service.update(this.entity, this.keys(request), request.body)); };
  delete = async (request: Request, response: Response) => {
    await this.service.delete(this.entity, this.keys(request));
    response.status(204).end();
  };
}
