import { ApiError } from "../errors/ApiError.js";
import { CrudRepository } from "../repositories/CrudRepository.js";
import type { EntityName } from "../repositories/entities.js";
import { validateEntity, validateKeys } from "../validators/entityValidator.js";

export class CrudService {
  constructor(private repository: CrudRepository) {}
  list(entity: EntityName) { return this.repository.list(entity); }
  async find(entity: EntityName, keys: unknown[]) {
    return this.require(await this.repository.find(entity, validateKeys(entity, keys)));
  }
  create(entity: EntityName, body: unknown) {
    return this.repository.create(entity, validateEntity(entity, body));
  }
  async update(entity: EntityName, keys: unknown[], body: unknown) {
    const parsed = validateKeys(entity, keys);
    return this.require(await this.repository.update(entity, parsed, validateEntity(entity, body, parsed)));
  }
  async delete(entity: EntityName, keys: unknown[]) {
    this.require(await this.repository.delete(entity, validateKeys(entity, keys)));
  }
  lookup(name: "departamentos" | "disciplinas" | "semestres") { return this.repository.lookup(name); }
  stats() { return this.repository.stats(); }
  private require<T>(value: T | undefined): T {
    if (!value) throw new ApiError(404, "NOT_FOUND", "Registro não encontrado.");
    return value;
  }
}
