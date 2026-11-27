import { ApiError } from "../errors/ApiError.js";
import { validateEntity, validateKeys } from "../validators/entityValidator.js";
export class CrudService {
    repository;
    constructor(repository) {
        this.repository = repository;
    }
    list(entity) { return this.repository.list(entity); }
    async find(entity, keys) {
        return this.require(await this.repository.find(entity, validateKeys(entity, keys)));
    }
    create(entity, body) {
        return this.repository.create(entity, validateEntity(entity, body));
    }
    async update(entity, keys, body) {
        const parsed = validateKeys(entity, keys);
        return this.require(await this.repository.update(entity, parsed, validateEntity(entity, body, parsed)));
    }
    async delete(entity, keys) {
        this.require(await this.repository.delete(entity, validateKeys(entity, keys)));
    }
    lookup(name) { return this.repository.lookup(name); }
    stats() { return this.repository.stats(); }
    require(value) {
        if (!value)
            throw new ApiError(404, "NOT_FOUND", "Registro não encontrado.");
        return value;
    }
}
//# sourceMappingURL=CrudService.js.map