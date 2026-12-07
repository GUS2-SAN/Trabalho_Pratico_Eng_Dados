# Configuração AWS e operação

O projeto está preparado para conexões remotas. A auditoria executou os serviços em bancos locais descartáveis; **nenhuma conexão AWS foi validada**. O grupo deve fornecer os endpoints e credenciais de um ambiente autorizado, registrar os resultados abaixo e confirmar a modalidade de hospedagem MongoDB com o professor. Este procedimento não provisiona recursos nem autoriza apagar dados compartilhados.

Use PostgreSQL 16 ou superior para a preparação SQL do DW. O ensaio executado usa PostgreSQL 16.15 e MongoDB 7.0.24; configurar endpoints não comprova compatibilidade de outra versão ou do ambiente AWS.

## Parâmetros privados

| Consumidor | Configuração |
| --- | --- |
| API PostgreSQL — `apps/api-relational/.env` | `DATABASE_URL` com endpoint RDS/database `universidade`/usuário da API; `PGSSL=true`; `PGSSL_CA` com caminho da CA PEM RDS; `CORS_ORIGIN` com origem da interface. |
| API MongoDB — `apps/api-nosql/.env` | `MONGO_URI` autenticada com database acadêmico, TLS e replica set/mongos; `MONGO_TRANSACTIONS=required`; `WEB_ORIGIN`. Execute uma instância escritora desta API. |
| Interface — `apps/web/.env.local` | `RELATIONAL_API_URL` e `NOSQL_API_URL` acessíveis ao servidor Next. São URLs internas, sem credenciais. |
| Scripts/launcher — `.env` raiz | `PG_SOURCE_HOST/PORT/DB/USER/PASSWORD`, `PG_SOURCE_SSL=true`, `PG_SOURCE_SSL_CA`; `DW_HOST/PORT/DATABASE/USER/PASSWORD`, `DW_SSL=true`, `DW_SSL_CA`; `MONGO_URI`; `CSV_DIR`; `HOP_HOME`. |
| JDBC Hop | `PG_SOURCE_SSLMODE=verify-full`, `DW_SSLMODE=verify-full` e os mesmos caminhos PEM em `PG_SOURCE_SSL_CA`/`DW_SSL_CA`. No GUI, ambiente privado baseado em `etl/config/aws.example.json`. |
| Administração DW | `DW_ADMIN_USER`/`DW_ADMIN_PASSWORD` somente para preparação/reset autorizado. A carga usa `DW_USER=ufs_etl`. |

Use nomes DNS presentes no certificado e a CA RDS obtida no [procedimento oficial da AWS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html). A API Node e os scripts verificam a cadeia TLS; o JDBC usa `verify-full`. Não misture parâmetros SSL na `DATABASE_URL` com `PGSSL`/`PGSSL_CA`, pois o parser do cliente pode substituir opções. Senhas em URLs precisam de percent-encoding. Não versionar `.env`, ambientes privados Hop ou certificados privados.

MongoDB deve estar realmente hospedado na AWS; Amazon DocumentDB não foi implementado nem validado como substituto. Se adotarem Atlas, confirmem provedor AWS e aceitação pelo professor. O ambiente final requer transações: standalone serve somente ao desenvolvimento. Transações e a fila de escrita da API não criam FKs nativas nem protegem alterações externas; veja [limites de integridade](mongodb-modeling.md).

No Hop, use `mongo-tls` para TLS convencional ou `mongo-atlas` para SRV. A JVM precisa confiar na CA do MongoDB; um arquivo `tlsCAFile` aceito pelo driver Node não configura automaticamente o truststore Java. Configure o truststore do Java/Hop conforme a infraestrutura e valide a conexão no GUI. Opções da URI aceitas pelo launcher e limitações são descritas em [etl/README.md](../etl/README.md). Não desabilite a verificação de certificados para contornar erros.

Se a CA não estiver entre as autoridades públicas da JVM, um administrador pode importá-la no `cacerts` de uma instalação Java dedicada ao Hop, usando `keytool -importcert -cacerts -alias ufs-mongo-ca -file <ca-publica.pem>`; a senha é solicitada interativamente. Confira a impressão digital da CA antes de aceitar e configure `HOP_JAVA_HOME` para essa instalação. Esse procedimento altera o truststore local e não foi executado pela auditoria. O arquivo PEM de CA contém certificados públicos, não a chave privada do servidor.

## Preparação administrativa PostgreSQL

Use um cliente `psql` com `sslmode=verify-full` e `sslrootcert` configurados, senha solicitada interativamente ou armazenada em mecanismo privado. No RDS autorizado, crie dois databases, que podem estar na mesma instância:

```sql
CREATE DATABASE universidade;
CREATE DATABASE universidade_dw;
```

No database fonte novo/vazio, aplique nesta ordem, com `psql -v ON_ERROR_STOP=1 -f <arquivo>`: `database/relational/bootstrap.sql`, `database/relational/universidade.sql`, `database/relational/post-restore.sql`. **O dump oficial começa removendo o schema**: só restaure em destino explicitamente reservado para o trabalho. Em um destino já preparado, verifique as tabelas sem restaurar novamente.

Como administrador, conectado à fonte, crie papéis separados e defina senhas com `\password ufs_app` e `\password leitor_fonte`:

```sql
CREATE ROLE ufs_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE leitor_fonte LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE universidade TO ufs_app, leitor_fonte;
GRANT USAGE ON SCHEMA universidade TO ufs_app, leitor_fonte;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA universidade TO ufs_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA universidade TO ufs_app;
GRANT SELECT ON ALL TABLES IN SCHEMA universidade TO leitor_fonte;
```

Esses comandos de criação são executados uma vez; se os papéis já existirem, confira seus atributos e aplique somente os grants necessários. Configure a API com `ufs_app` e o Hop com `leitor_fonte`. O Hop projeta somente CPF/nome de usuários e não extrai senhas.

Conectado a `universidade_dw`, aplique `warehouse/schema.sql`, `warehouse/staging.sql` e `warehouse/etl-user.sql`. Defina a senha com `\password ufs_etl`. Não aplique `warehouse/dev.sql`: ele contém apenas a senha pública do Docker local. O papel de integração recebe CONNECT, USAGE, DML, sequências e funções do schema `dw`; não recebe CREATE, TRUNCATE, CREATEDB, CREATEROLE ou SUPERUSER. Os privilégios padrão se aplicam aos objetos futuros criados pelo administrador que executar o script. Confira também privilégios herdados de outros papéis antes da avaliação; o script não revoga concessões antigas de um ambiente compartilhado. Referência: [GRANT no PostgreSQL 16](https://www.postgresql.org/docs/16/sql-grant.html).

## Preparação MongoDB

O administrador deve configurar o MongoDB em replica set ou mongos, autenticação, TLS e usuários do database acadêmico: um usuário da API com leitura/escrita e um leitor para o Hop. A conta usada na preparação precisa criar coleções/validators/índices; o leitor não precisa disso. Use `mongosh` para conferir `db.hello()` e conectividade antes de iniciar a aplicação.

Em um database de ensaio novo/autorizado, configure a URI administrativa privada na raiz e execute `npm run db:nosql:reset`; o comando recria as coleções, aplica validators/índices e o seed. Depois troque a URI raiz pelo leitor para o Hop e configure a API com seu usuário escritor. Execute `npm run db:nosql:verify` com uma conta de QA que possa executar probes de inserção e sua limpeza; esse comando não é adequado ao leitor. Após os probes, a auditoria deve terminar sem órfãos. Nunca selecione `admin`, `config` ou `local` como database acadêmico.

## Ensaio e comprovação

Restrinja as portas PostgreSQL/MongoDB aos hosts autorizados por security groups e regras de rede. A interface contém CRUDs sem autenticação; use rede privada, túnel ou controle de acesso da infraestrutura durante a apresentação, sem publicar escrita irrestrita na internet.

1. Confirme DNS, portas, CA, autenticação e databases; execute as verificações da fonte com as credenciais correspondentes.
2. Inicie as APIs e Next com `npm run dev`; confira `GET /health` em ambas as APIs. Demonstre os oito CRUDs e seus efeitos por SELECT/`find`, inclusive erros de domínio e FK.
3. Prepare os dez CSVs, instale o plugin MongoDB no Hop e execute `npm run etl:run -- --check`.
4. Em DW reservado para o ensaio, com autorização para apagar seus dados, execute `npm run dw:reset`. Mostre as quatro dimensões e a fato vazias. Sem autorização de reset, use um database de teste novo.
5. Execute `npm run etl:run` com `ufs_etl` e `npm run dw:verify`. Registre log, versão, duração, contagens, origens, conflitos, métricas e ausência de duplicatas/FKs quebradas.
6. Reexecute com as mesmas fontes e compare conteúdo/contagens; depois faça alterações válidas pelos CRUDs de teste e confira o efeito após nova carga. Siga [demo.md](demo.md).

Somente marque “validado na AWS” na [matriz](requisitos.md) após esse ensaio. Não divulgue credenciais nos logs/evidências.

## Diagnóstico

| Sintoma | Conferência |
| --- | --- |
| Timeout/health indisponível | DNS, security group, rota/VPN, porta, processo da API e URL interna configurada no Next. |
| Falha de certificado | Endpoint DNS correto, CA vigente e legível; truststore JVM para MongoDB; não usar IP com certificado de hostname. |
| Autenticação recusada | Database, papel, senha escapada e `authSource` MongoDB; não registrar a senha para depurar. |
| MongoDB recusa `required` | `db.hello()` precisa indicar replica set/mongos; conferir URI e membros alcançáveis. |
| Referências órfãs | Executar auditor06; revisar alterações administrativas que ignoraram os serviços; não atribuir garantia de FK ao MongoDB. |
| Hop sem MongoDB Input | Instalar `hop-tech-mongodb` pelo Marketplace da distribuição 2.20. |
| JDBC/permission denied | Conexão `PG_SOURCE` deve ler a fonte; `DW` aponta para outro database, com schema e grants preparados por administrador. |
| CSV ausente/hash/layout divergente | Verificar `CSV_DIR`/manifest e arquivo completo; baixar novamente da origem; se o portal mudou o layout, revisar e regenerar, sem remapear posições silenciosamente. |
| Workflow abortou | Identificar a primeira etapa com erro; corrigir e reexecutar o workflow completo. A carga inteira não é uma única transação. |
