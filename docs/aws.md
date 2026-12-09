# AWS: configuração e operação

O ambiente remoto usa PostgreSQL RDS na região `us-east-1`, database fonte `atividade2`/schema `universidade` e DW separado `universidade_dw`/schema `dw`. O MongoDB usa `atividade2`, em EC2, com acesso por túnel SSH. Os três destinos estão preparados com TLS e usuários dedicados. Os resultados dos ensaios constam em [validação](validacao.md).

A rotina abaixo reutiliza os destinos existentes. **Não execute resets, restaure o dump ou recrie databases nesse ambiente para simplesmente iniciar a aplicação.** O dump remove o schema e os comandos `*:reset` apagam dados; a [demonstração com DW vazio](demo.md) exige um destino de ensaio reservado e autorização específica. Preserve também os documentos MongoDB preexistentes.

## Arquivos privados e papéis

Copie os exemplos apenas se os arquivos privados ainda não existirem; não substitua configurações já preenchidas. Senhas, endpoints, IDs, credenciais AWS e arquivos privados ficam fora do Git.

| Consumidor | Configuração remota |
| --- | --- |
| API PostgreSQL — `apps/api-relational/.env` | `DATABASE_URL` para RDS/database `atividade2`, papel `ufs_app`; `PGSSL=true`; `PGSSL_CA` aponta para a CA PEM RDS; `CORS_ORIGIN=http://localhost:3000`. |
| API MongoDB — `apps/api-nosql/.env` | `MONGO_URI` do usuário escritor em `localhost:27017/atividade2`, autenticada e com TLS verificado; `replicaSet=ufs`, `directConnection=true`, `tlsCAFile` com a CA local; `MONGO_TRANSACTIONS=required`; `WEB_ORIGIN=http://localhost:3000`. |
| Next — `apps/web/.env.local` | `DEMO_ENVIRONMENT=aws`, `RELATIONAL_API_URL=http://localhost:3001` e `NOSQL_API_URL=http://localhost:3002`. A etiqueta do perfil fica separada do status das APIs. |
| Scripts e ETL — `.env` raiz | `PG_SOURCE_HOST/PORT/DB/USER/PASSWORD`, com `PG_SOURCE_DB=atividade2` e `PG_SOURCE_USER=ufs_reader`; `DW_HOST/PORT/DATABASE/USER/PASSWORD`, com `DW_DATABASE=universidade_dw` e `DW_USER=ufs_etl`; ambos em porta `5432`. |
| TLS PostgreSQL — `.env` raiz | `PG_SOURCE_SSL=true`, `DW_SSL=true`, `PG_SOURCE_SSLMODE=verify-full`, `DW_SSLMODE=verify-full`; `PG_SOURCE_SSL_CA` e `DW_SSL_CA` indicam a CA PEM RDS. |
| MongoDB e Hop — `.env` raiz | `MONGO_URI` autenticada com TLS verificado para os scripts Node; `MONGO_DATABASE=atividade2`; `HOP_MONGO_URI` do leitor, conforme abaixo; `MONGO_TLS_CA` indica a CA pública MongoDB. |
| Administração DW — `.env` raiz | `DW_ADMIN_USER` e **`DW_ADMIN_PASSWORD` privados** são exclusivos da preparação/reset autorizado. A carga usa `DW_USER=ufs_etl` e sua própria `DW_PASSWORD`. |

No PostgreSQL, `ufs_app` atende aos CRUDs e às consultas de referência. `ufs_reader` lê a fonte para a integração: a projeção de `usuario` é somente `cpf,nome`, sem senha. `ufs_etl` trabalha no schema `dw`, com DML, sequências e funções necessárias à carga, sem `SUPERUSER`, `CREATEDB`, `CREATEROLE`, `CREATE` ou `TRUNCATE`. A preparação desses privilégios é administrativa; consulte [etl-user.sql](../warehouse/etl-user.sql), sem ampliar o leitor para todas as colunas de usuário.

Use o DNS do endpoint RDS, com a [CA oficial RDS](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem), e mantenha a verificação da cadeia e do hostname. Não misture opções SSL na `DATABASE_URL` com `PGSSL`/`PGSSL_CA`. Senhas e caminhos inseridos em URIs precisam de percent-encoding. O arquivo de CA contém certificados públicos; nunca forneça a chave privada do servidor.

As conexões JDBC têm keepalive, conexão limitada a 10 segundos e leitura limitada a 300 segundos. Isso permite ao workflow sinalizar uma falha de rede em vez de aguardar indefinidamente. O servidor envia probes de keepalive após 60 segundos de inatividade. Esses limites estão nos metadados `rdbms` e precisam ser reavaliados para cargas maiores que as deste trabalho; veja as [opções oficiais pgJDBC](https://jdbc.postgresql.org/documentation/use/).

## Sessão AWS e túnel MongoDB

Requer AWS CLI, OpenSSH (`ssh` e `ssh-keygen`) e um perfil privado `ufs` autenticado. No AWS Academy/Learner Lab, renove **access key, secret key e session token** quando a sessão expirar, no perfil do arquivo privado `~/.aws/credentials`. Configure a região `us-east-1`. Credenciais temporárias da conta AWS são diferentes das senhas dos bancos; não as copie para o repositório.

Restrinja as regras de entrada ao IPv4 público **de saída atual**, com máscara `/32`: PostgreSQL RDS em `5432` e SSH EC2 em `22`. O endereço de saída pode mudar. Não abra `27017` publicamente: o MongoDB é alcançado pela interface local da EC2 através do SSH.

Na `.env` raiz, configure:

```dotenv
AWS_PROFILE=ufs
AWS_REGION=us-east-1
AWS_MONGO_INSTANCE_ID=<id-da-instancia-autorizada>
AWS_SSH_USER=ubuntu
MONGO_TUNNEL_PORT=27017
```

A porta local `27017` deve estar livre; encerre o MongoDB local/Compose que a ocupar. Em um terminal na raiz, mantenha em execução:

```powershell
npm run aws:tunnel
```

O launcher consulta o ID exato da instância, exige estado `running`, IPv4 público e zona correspondente à região. Gera uma chave temporária em `.cache/aws-tunnel`, envia apenas a chave pública via EC2 Instance Connect e inicia o OpenSSH, sem criar recursos AWS. O encaminhamento é `127.0.0.1:27017` → EC2 `127.0.0.1:27017`. O pin de host permanece em `.cache/aws-integration/known_hosts`, associado ao instance ID; alteração de chave conhecida exige investigação. Ctrl+C encerra o processo e remove sua chave temporária.

O MongoDB usa autenticação, TLS obrigatório e replica set **`ufs`**, cujo membro anuncia **`localhost:27017`**. A porta local igual à anunciada permite ao plugin oficial Hop descobrir o membro pelo túnel. Se o nome, hostname ou porta anunciados mudarem, revise a topologia; alterar apenas `MONGO_TUNNEL_PORT` não basta para o Hop. O certificado inclui `localhost` e `127.0.0.1` no SAN. Não desabilite validação de certificados nem de hostname.

O certificado atual do servidor vence em **7 de março de 2027**, no fuso desta estação (UTC−3). A renovação administrativa deve preservar esses SANs e a cadeia confiável pelos clientes Node e Java. A CA pública e os materiais administrativos locais ficam em `.cache/aws-integration`; mantenha uma cópia privada desses materiais e dos arquivos `.env`. O backup verificado do MongoDB permanece na EC2, em `/var/backups/ufs-mongo`, e não faz parte do repositório.

## Apache Hop e CA MongoDB

Use Apache Hop **2.20.0**, JDK 21 ou superior com `java` e `keytool`, e o plugin MongoDB do Marketplace oficial. No diretório instalado do Hop, configure o JDK e execute:

```powershell
$env:HOP_JAVA_HOME = '<diretorio-do-JDK>'
.\hop.bat marketplace install hop-tech-mongodb:2.20.0
```

Na `.env` raiz, defina `HOP_HOME`, `HOP_JAVA_HOME` e `CSV_DIR=etl/data`. A instalação privada desta estação fica em `.cache/aws-integration/hop-runtime/hop`; ela é ignorada pelo Git. Uma nova estação deve obter a distribuição no [Apache Hop](https://hop.apache.org/download/) e conferir seu SHA-512 oficial.

A URI do Node pode conter `replicaSet`, `directConnection` e `tlsCAFile`. O launcher Hop recusa opções que seus metadados não representam; por isso, configure **`HOP_MONGO_URI` separada**, com o leitor e sem esses três parâmetros:

```text
mongodb://<leitor>:<senha-codificada>@localhost:27017/atividade2?authSource=<database-autenticacao>&tls=true
```

Defina `MONGO_TLS_CA` como caminho da CA pública PEM. O launcher cria um truststore PKCS12 temporário em `.cache/hop-launch`, fornece-o somente à JVM do Hop e o remove ao terminar. Isso não modifica o `cacerts` do JDK nem exige plugin/JAR personalizado. `HOP_MONGO_URI` não altera a URI da API. Não publique arquivos de ambiente privados do Hop; os [perfis versionados](../etl/README.md) usam variáveis.

## Operação e evidências

Com o túnel ativo e os arquivos privados configurados, em outro terminal na raiz:

```powershell
npm run aws:verify
npm run dev
```

Abra `http://localhost:3000`; APIs em `3001` e `3002`, ambas com `GET /health`. Use uma instância escritora da API MongoDB. A interface oferece os oito CRUDs e não contém autenticação própria: restrinja seu acesso pela infraestrutura. `/dw` apresenta o roteiro; os resultados reais são consultados no PostgreSQL.

`aws:verify` é somente leitura: verifica TLS, identidade, estruturas e privilégios PostgreSQL, além de ping/hello, coleções, validators e índices MongoDB. O resultado sanitizado fica em `.cache/aws-integration/readiness.json`. Saída zero comprova esses checks, não execução de CRUD ou ETL. `db:nosql:verify` usa probes de escrita e limpeza; não o substitua por uma checagem somente leitura nem execute com o leitor.

Para a integração, prepare os dez CSVs oficiais conforme [ETL](etl.md), mantenha o túnel e execute:

```powershell
npm run etl:run -- --check
npm run etl:run
npm run dw:verify
```

`--check` confere instalação, plugin, URI/CA e os dez CSVs com manifest, SHA-256 e cabeçalhos; não testa conectividade nem executa a carga. A carga completa reconcilia dados do DW: utilize o destino reservado para a integração. Registre versões, contagens, métricas, origens e reexecução idempotente segundo [demo.md](demo.md), [validação](validacao.md) e [matriz](requisitos.md). Logs e evidências compartilhados devem omitir credenciais, endpoints e identificadores da conta.

## Diagnóstico

| Sintoma | Conferência |
| --- | --- |
| Sessão AWS expirada/Instance Connect recusado | Lab ativo, três credenciais temporárias renovadas no perfil `ufs`, permissão EIC, ID/região/usuário corretos. |
| Porta `27017` ocupada | Encerre o MongoDB local/Compose conflitante; mantenha a porta igual à anunciada pelo replica set. |
| SSH ou RDS em timeout | IPv4 público de saída atual `/32`, security groups, estado da instância e regras de rede. |
| SSH conecta e o encaminhamento MongoDB retorna `Connection refused` | Confira `systemctl status mongod` e `journalctl -u mongod -b` na EC2. Após um boot, verifique a compatibilidade entre o kernel carregado e a versão instalada do MongoDB. Preserve o backup antes de atualizar. [Notas de compatibilidade MongoDB](https://www.mongodb.com/docs/v8.0/release-notes/8.0/). |
| Certificado recusado | CA vigente/legível; DNS RDS correto; SAN `localhost` no MongoDB e truststore temporário Java. |
| MongoDB recusa transações | Replica set `ufs` inicializado, primário disponível, membro anunciado e alcançável em `localhost:27017`. |
| Autenticação recusada | Usuário/database, senha codificada na URI e `authSource`; não imprima a senha para depurar. |
| Hop recusa opção MongoDB | Use `HOP_MONGO_URI` compatível com o perfil oficial; mantenha os parâmetros específicos do Node na `MONGO_URI`. |
| Hop sem MongoDB Input | Instale `hop-tech-mongodb:2.20.0` pelo Marketplace da distribuição correspondente. |
| CSV/hash/layout divergente | Confira `CSV_DIR` e manifest; obtenha o arquivo completo na origem e revise mudanças de layout. |
| Workflow abortou | Corrija a primeira etapa com erro e reexecute o workflow completo; a carga não é uma transação única. |
