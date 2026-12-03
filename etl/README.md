# Apache Hop

Requer Apache Hop 2.20, Java 21 e os plugins PostgreSQL/MongoDB. Instale o plugin `hop-tech-mongodb` pelo Marketplace da distribuição quando ausente. As extrações e cargas usam transformações nativas, com `.hpl` e `.hwf` diretamente versionados.

## Preparar

Na raiz, copie `.env.example` para `.env` e ajuste as conexões. Para desenvolvimento, `docker compose -f docker-compose.dev.yml up -d` cria PostgreSQL fonte, MongoDB standalone e PostgreSQL DW dedicado. A senha pública `local-dev-only` pertence somente a esse ambiente.

```sh
npm install
npm run db:relational:reset
npm run db:nosql:reset
npm run dw:reset
npm run etl:download
```

O reset DW usa `DW_ADMIN_USER`/`DW_ADMIN_PASSWORD` quando configurados. O workflow usa `DW_USER=ufs_etl`, que possui somente os privilégios de integração. Na AWS, o administrador deve aplicar `warehouse/schema.sql`, `warehouse/staging.sql` e `warehouse/etl-user.sql`, e atribuir a senha privada ao papel `ufs_etl` pelo cliente PostgreSQL. Não use `warehouse/dev.sql` na AWS.

## CSVs

O downloader consulta os catálogos oficiais [Unidades Acadêmicas](https://dados.ufs.br/dataset/unidades_academicas), [Componentes Curriculares](https://dados.ufs.br/dataset/componentes_curriculares), [Docentes](https://dados.ufs.br/dataset/docentes) e [Turmas](https://dados.ufs.br/dataset/turmas). Obtém os sete anos de 2020 a 2026 e registra URLs, headers, delimitador, encoding e SHA256 em `CSV_DIR/manifest.json`.

Arquivos esperados: `departamentos.csv`, `disciplinas.csv`, `professores.csv`, `turmas-2020.csv` … `turmas-2026.csv`. São ignorados pelo Git e podem ser preparados em qualquer computador. Configure `CSV_DIR`; o layout versionado fica em `etl/config/csv-layout.json`. Mudanças oficiais de cabeçalho exigem atualizar o layout e regenerar os pipelines, sem adaptar silenciosamente posições de colunas.

## Executar

Configure `HOP_HOME` com a instalação local do Hop e execute `npm run etl:run`. O launcher prepara o projeto e valida os CSVs antes da carga. `npm run etl:hop` é um alias. Para usar a interface gráfica, cadastre um projeto com home na raiz do repositório e arquivo de configuração `etl/config/project-config.json`, configure um ambiente privado com base em `local.example.json` ou `aws.example.json`, e abra `etl/workflows/carga-completa.hwf`.

Todos os caminhos internos usam `${PROJECT_HOME}`/`${CSV_DIR}`. Credenciais pertencem ao `.env` ou ao ambiente privado; as conexões versionadas contêm apenas referências a variáveis. `MONGO_URI` é usada pelas APIs e scripts; o launcher a converte para as variáveis da conexão Hop. No GUI, configure `MONGO_HOST`, `MONGO_PORT`, `MONGO_DATABASE`, `MONGO_AUTH_DATABASE`, `MONGO_USER`, `MONGO_PASSWORD` e selecione `MONGO_CONNECTION=mongo` ou `mongo-atlas` para SRV.

O workflow termina a extração antes das dimensões e só executa a fato depois delas. Interrompe na primeira falha. As dimensões fazem UPSERT; a fato usa reconciliação transacional. Após a carga, execute `npm run dw:verify`.

## Verificar e alterar

`npm run etl:generate` regenera os artefatos a partir do layout CSV e dos SQLs `warehouse/load-*.sql`; `npm run lint` verifica se estão atualizados. Não altere SQL embutido no XML manualmente. `npm run test:integration` verifica as regras com bancos descartáveis; `npm run test:csv` carrega os dez arquivos oficiais num PostgreSQL embarcado, sem conexões externas. As regras de identidade, filtros e limitações estão em [docs/etl.md](../docs/etl.md) e [docs/star-schema.md](../docs/star-schema.md).
