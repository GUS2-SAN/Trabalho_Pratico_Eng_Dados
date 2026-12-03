# API NoSQL — Parte 2

Express 5, TypeScript e Mongoose. Execute os comandos a partir da raiz do repositório.

```bash
cp apps/api-nosql/.env.example apps/api-nosql/.env
npm run db:nosql:reset
npm run dev -w @ufs/api-nosql
```

`npm run db:nosql:reset` recria as coleções acadêmicas no database da URI, instala validators/índices, aplica o seed oficial e testa as restrições. O comando é a confirmação da reinicialização. `GET /health` consulta o banco de verdade; `GET /api/nosql/stats` conta as quatro entidades.

| Recurso | Chave no GET/PUT/DELETE por ID |
| --- | --- |
| `/api/nosql/usuarios` | `cpf` |
| `/api/nosql/estudantes` | `mat_estudante` |
| `/api/nosql/cursos` | `idcurso` |
| `/api/nosql/vinculos` | `idvinculo` |

Cada recurso oferece GET da lista, GET `/:id`, POST, PUT `/:id` e DELETE `/:id`. Listas são arrays; detalhes e mutações são objetos. DELETE retorna 204. PUT substitui campos opcionais por null quando omitidos, preservando a chave e a senha se ausentes. Senhas nunca são devolvidas. IDs numéricos são gerados atomicamente por contador quando omitidos. Chaves naturais podem ser alteradas com propagação de referências.

```bash
npm test -w @ufs/api-nosql
# Integração real: cria e remove somente um database temporário ufs_integration_*.
# Configure MONGO_TEST_URI em seu shell, usando uma conta de teste autorizada.
npm test -w @ufs/api-nosql
```

Sem `MONGO_TEST_URI`, os testes de domínio são executados e o teste de integração é explicitamente marcado como ignorado. Para AWS, configure MongoDB real em EC2 com rede privada/TLS, ou outro MongoDB hospedado na AWS. Amazon DocumentDB não é tratado como substituto compatível: validators e transações devem ser verificados no produto escolhido.

`MONGO_TRANSACTIONS=auto` usa transações quando o servidor informa replica set ou mongos. No modo standalone, use somente uma instância escritora da API; a fila evita corridas dentro do processo. Escritas diretas no banco e interrupção do processo durante uma sequência não possuem as garantias transacionais. Veja [modelagem](../../docs/mongodb-modeling.md).
