# Arquitetura

O monorepo separa as três partes do trabalho e compartilha apenas os contratos e domínios comuns. O SQL oficial é a fonte da estrutura relacional; ajustes de sequências após a restauração não alteram tabelas, domínios ou restrições.

```mermaid
flowchart LR
    Web[Next.js / React] --> Rel[API relacional · pg]
    Web --> NoSQL[API NoSQL · Mongoose]
    Rel --> PG[(PostgreSQL universidade)]
    NoSQL --> Mongo[(MongoDB universidade)]
    PG --> Hop[Apache Hop]
    Mongo --> Hop
    CSV[CSV oficiais UFS] --> Hop
    Hop --> DW[(PostgreSQL universidade_dw · schema dw)]
```

## Aplicações

| Aplicação | Porta | Responsabilidade |
| --- | --- | --- |
| `apps/web` | 3000 | Navegação própria de cada parte, formulários e consulta de status |
| `apps/api-relational` | 3001 | Usuários, professores, turmas, leciona e lookups de leitura |
| `apps/api-nosql` | 3002 | Usuários, estudantes, cursos, vínculos e manutenção de referências |

As APIs usam rotas, controllers, serviços, repositórios e validação. `server.ts` inicializa o serviço; as consultas SQL ficam visíveis nos repositórios. No MongoDB, serviços verificam referências e propagam as alterações de chave e exclusão permitidas. A modelagem completa está em [mongodb-modeling.md](mongodb-modeling.md).

O navegador chama o proxy do Next, que encaminha somente recursos permitidos para os endereços configurados no servidor. Nenhuma conexão de banco é enviada ao navegador. Listagens retornam arrays; itens retornam objetos; exclusões retornam 204. Erros seguem `{ "error": { "code": "...", "message": "..." } }`. `/health` consulta o banco de cada API.

## Integração

`database/` prepara as fontes; `warehouse/` define estrutura, carga e verificação; `etl/` contém os artefatos Apache Hop legíveis e versionados. A ordem é staging → departamento → professor/disciplina/semestre → fato. O DW usa usuário de carga próprio e database separado. Consulte [star-schema.md](star-schema.md) e [etl.md](etl.md) para grão, precedência, normalização e limites das fontes.

## Ambientes

Docker Compose fornece os três bancos locais. APIs e scripts recebem configuração por variáveis de ambiente; a mesma aplicação pode apontar para AWS. Segredos ficam nos arquivos locais ignorados ou no ambiente de implantação. Em MongoDB standalone, a fila de escrita protege uma única instância da API; atomicidade entre documentos exige replica set ou mongos. As restrições declarativas do PostgreSQL continuam sob responsabilidade do banco.
