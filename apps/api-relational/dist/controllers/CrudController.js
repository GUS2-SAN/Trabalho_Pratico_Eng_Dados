export class CrudController {
    service;
    entity;
    constructor(service, entity) {
        this.service = service;
        this.entity = entity;
    }
    keys(request) {
        return this.entity === "leciona"
            ? [request.params.idTurma, request.params.matProfessor] : [request.params.id];
    }
    list = async (_request, response) => { response.json(await this.service.list(this.entity)); };
    find = async (request, response) => { response.json(await this.service.find(this.entity, this.keys(request))); };
    create = async (request, response) => { response.status(201).json(await this.service.create(this.entity, request.body)); };
    update = async (request, response) => { response.json(await this.service.update(this.entity, this.keys(request), request.body)); };
    delete = async (request, response) => {
        await this.service.delete(this.entity, this.keys(request));
        response.status(204).end();
    };
}
//# sourceMappingURL=CrudController.js.map