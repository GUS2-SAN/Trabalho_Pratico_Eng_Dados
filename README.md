# Trabalho Prático de Engenharia de Dados — UFS

Projeto acadêmico com oito CRUDs e um fluxo de integração em Apache Hop. A interface usa Next.js. Duas APIs Express acessam PostgreSQL com SQL parametrizado e MongoDB com Mongoose.

| Parte | Entrega |
| --- | --- |
| PostgreSQL | Usuários, professores, turmas e leciona com chave composta. O schema segue o [dump oficial](database/relational/universidade.sql). |
| MongoDB | Usuários, estudantes, cursos e vínculos. O [modelo documental](docs/mongodb-modeling.md) incorpora leciona e cursa à turma e aplica validators e índices. |
| Data warehouse | PostgreSQL, MongoDB e CSVs oficiais de 2020 a 2026 alimentam quatro dimensões e a fato por turma e professor. [Esquema estrela](docs/star-schema.md). |

## Executar localmente

Instale Git, Node.js 22.17 ou superior, npm e Docker com Compose. Deixe livres as portas 3000, 3001, 3002, 5432, 5433 e 27017.

Em um clone novo, prepare os arquivos de configuração pelo PowerShell:

```powershell
git clone https://github.com/GUS2-SAN/Trabalho_Pratico_Eng_Dados.git
cd Trabalho_Pratico_Eng_Dados
npm ci
Copy-Item .env.example .env
Copy-Item apps/api-relational/.env.example apps/api-relational/.env
Copy-Item apps/api-nosql/.env.example apps/api-nosql/.env
Copy-Item apps/web/.env.example apps/web/.env.local
docker compose -f docker-compose.dev.yml up -d --wait
```

Os exemplos apontam para o Compose e definem `DEMO_ENVIRONMENT=local` em `apps/web/.env.local`. O PostgreSQL restaura o dump e prepara o DW na criação dos volumes. Em Linux ou macOS, substitua `Copy-Item` por `cp`. Se o PowerShell bloquear `npm.ps1`, use `npm.cmd`.

Na primeira execução, carregue o seed MongoDB no banco local e inicie as aplicações:

```powershell
npm run db:nosql:reset
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000). As APIs respondem em [3001/health](http://localhost:3001/health) e [3002/health](http://localhost:3002/health). A página `/dw` contém o roteiro de consulta ao warehouse.

Nas execuções seguintes, suba o Compose e rode `npm run dev`. Os volumes preservam os dados. Use `db:relational:reset`, `db:nosql:reset` e `dw:reset` apenas para recomeçar em bancos de ensaio. Esses comandos apagam dados do destino configurado.

## Usar os bancos da AWS

O perfil remoto usa a fonte `atividade2` e o DW `universidade_dw` no RDS, além de MongoDB em uma EC2. Configure os arquivos privados das APIs e da raiz segundo o [guia AWS](docs/aws.md). São necessários AWS CLI com o perfil `ufs` autenticado, OpenSSH, os certificados de CA e permissões para o EC2 Instance Connect. Use `MONGO_TRANSACTIONS=required` na API NoSQL remota.

Defina `DEMO_ENVIRONMENT=aws` em `apps/web/.env.local` ao usar esse perfil. A etiqueta identifica o perfil escolhido e o indicador de disponibilidade acompanha o health check da API.

Deixe a porta local 27017 livre e mantenha o túnel aberto em um terminal:

```powershell
npm run aws:tunnel
```

Em outro terminal, confira os destinos e inicie a aplicação:

```powershell
npm run aws:verify
npm run dev
```

`aws:verify` consulta TLS, estruturas e permissões. O guia explica as regras de rede, os papéis do banco e a renovação da sessão do Learner Lab. Os arquivos `.env`, certificados privados e credenciais ficam fora do Git. Use os bancos provisionados com seus dados existentes.

## Executar a integração

Instale Apache Hop 2.20, um JDK 21 ou superior e o plugin `hop-tech-mongodb` pelo Marketplace. Preencha `HOP_HOME` no `.env` raiz e use `HOP_JAVA_HOME` se precisar indicar o JDK. Reserve `universidade_dw` para a carga e confirme que o usuário `ufs_etl` tem os privilégios preparados para o schema `dw`.

```powershell
npm run etl:download
npm run etl:run -- --check
npm run etl:run
npm run dw:verify
```

O download gera o manifesto dos dez CSVs oficiais. O pré-check confere o plugin e a integridade dos arquivos. Na AWS, mantenha o túnel ativo e configure `HOP_MONGO_URI` e `MONGO_TLS_CA` conforme o guia. Para executar na interface gráfica do Hop, abra [carga-completa.hwf](etl/workflows/carga-completa.hwf) após configurar o projeto e o ambiente. [Instruções do Hop](etl/README.md).

## Testes e apresentação

```powershell
npm run build
npm run lint
npm test
npm run test:integration
```

A última validação local registrou 107 testes aprovados e dois condicionais ignorados na suíte comum. Os oito CRUDs passaram em 70 requisições pelo proxy Next. A carga e a recarga produziram 93.320 fatos, com contagens e checksums iguais. A primeira carga AWS também foi concluída. A recarga remota ficou pendente após o MongoDB da EC2 falhar no boot e o Learner Lab restringir o acesso à instância. [Relatório de validação](docs/validacao.md).

- [Roteiro de apresentação](docs/demo.md) e [checklist da avaliação](docs/demo.md#checklist-da-avaliação)
- [Arquitetura e declaração de assistência de IA](docs/arquitetura.md)
- [Matriz de requisitos](docs/requisitos.md) e [guia de estudo](docs/guia-estudo.md)
