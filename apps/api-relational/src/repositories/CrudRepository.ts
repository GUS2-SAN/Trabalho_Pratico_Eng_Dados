import type { Database } from "../database/pool.js";
import { entities, type EntityName } from "./entities.js";

// Identificadores vêm exclusivamente de entities.ts; valores do cliente são parâmetros.
export class CrudRepository {
  constructor(private database: Database) {}

  async list(entityName: EntityName) {
    const entity = entities[entityName];
    return (await this.database.query(`${entity.select} ORDER BY ${entity.order}`)).rows;
  }

  async find(entityName: EntityName, keys: unknown[]) {
    const entity = entities[entityName];
    const predicate = entity.keys.map((key, index) => `${entity.alias}.${key} = $${index + 1}`).join(" AND ");
    return (await this.database.query(`${entity.select} WHERE ${predicate}`, keys)).rows[0];
  }

  async create(entityName: EntityName, data: Record<string, unknown>) {
    const entity = entities[entityName];
    const columns = entity.columns.filter(column => Object.hasOwn(data, column));
    const parameters = columns.map((_, index) => `$${index + 1}`).join(", ");
    const generated = entity.generated && !Object.hasOwn(data, entity.generated);
    const conflict = generated ? ` ON CONFLICT (${entity.generated}) DO NOTHING` : "";
    const sql = `INSERT INTO universidade.${entity.table} (${columns.join(", ")}) VALUES (${parameters})${conflict} RETURNING ${entity.returning}`;
    // Explicit or updated IDs do not advance a PostgreSQL sequence. Consume the next
    // value on a generated-PK collision; other UNIQUE violations still reach the client.
    for (;;) {
      const result = await this.database.query(sql, columns.map(column => data[column]));
      if (result.rows[0] || !generated) return result.rows[0];
    }
  }

  async update(entityName: EntityName, keys: unknown[], data: Record<string, unknown>) {
    const entity = entities[entityName];
    const columns = entity.columns.filter(column => Object.hasOwn(data, column));
    const assignments = columns.map((column, index) => `${column} = $${index + 1}`).join(", ");
    const predicate = entity.keys.map((key, index) => `${key} = $${columns.length + index + 1}`).join(" AND ");
    const result = await this.database.query(
      `UPDATE universidade.${entity.table} SET ${assignments} WHERE ${predicate} RETURNING ${entity.returning}`,
      [...columns.map(column => data[column]), ...keys],
    );
    return result.rows[0];
  }

  async delete(entityName: EntityName, keys: unknown[]) {
    const entity = entities[entityName];
    const predicate = entity.keys.map((key, index) => `${key} = $${index + 1}`).join(" AND ");
    return (await this.database.query(
      `DELETE FROM universidade.${entity.table} WHERE ${predicate} RETURNING ${entity.keys.join(", ")}`, keys,
    )).rows[0];
  }

  async lookup(name: "departamentos" | "disciplinas" | "semestres") {
    const statements = {
      departamentos: "SELECT cod_depto, nome FROM universidade.departamento ORDER BY nome, cod_depto",
      disciplinas: "SELECT cod_disc, nome, creditos, depto_responsavel FROM universidade.disciplina ORDER BY nome, cod_disc",
      semestres: "SELECT ano, semestre, data_inicio, data_fom FROM universidade.semestre ORDER BY ano DESC, semestre DESC",
    };
    return (await this.database.query(statements[name])).rows;
  }

  async stats() {
    return (await this.database.query(`SELECT
      (SELECT COUNT(*)::integer FROM universidade.usuario) AS usuarios,
      (SELECT COUNT(*)::integer FROM universidade.professor) AS professores,
      (SELECT COUNT(*)::integer FROM universidade.turma) AS turmas,
      (SELECT COUNT(*)::integer FROM universidade.leciona) AS leciona`)).rows[0];
  }
}
