# Apache Hop

Requer Apache Hop 2.20, Java 21 e os plugins PostgreSQL/MongoDB. Instale o plugin `hop-tech-mongodb` pelo Marketplace da distribuição quando ausente. As extrações e cargas usam transformações nativas, com `.hpl` e `.hwf` diretamente versionados.

## Preparar

Na raiz, copie `.env.example` para `.env` e ajuste as conexões. Para desenvolvimento, `docker compose -f docker-compose.dev.yml up -d` cria PostgreSQL fonte, MongoDB standalone e PostgreSQL DW dedicado. A senha pública `local-dev-only` pertence somente a esse ambiente.

```sh
npm ci
npm run db:relational:reset
npm run db:nosql:reset
npm run dw:reset
npm run etl:download
```

Os resets apagam os dados dos destinos configurados: use somente bancos de ensaio autorizados. O reset DW usa `DW_ADMIN_USER`/`DW_ADMIN_PASSWORD` quando configurados. O workflow usa `DW_USER=ufs_etl`, que possui somente os privilégios de integração. Na AWS, o administrador deve aplicar `warehouse/schema.sql`, `warehouse/staging.sql` e `warehouse/etl-user.sql`, e atribuir a senha privada ao papel `ufs_etl` pelo cliente PostgreSQL. Não use `warehouse/dev.sql` na AWS. Consulte [AWS e diagnóstico](../docs/aws.md).

## CSVs

O downloader consulta os catálogos oficiais [Unidades Acadêmicas](https://dados.ufs.br/dataset/unidades_academicas), [Componentes Curriculares](https://dados.ufs.br/dataset/componentes_curriculares), [Docentes](https://dados.ufs.br/dataset/docentes) e [Turmas](https://dados.ufs.br/dataset/turmas). Obtém os sete anos de 2020 a 2026 e registra URLs, headers, delimitador, encoding e SHA256 em `CSV_DIR/manifest.json`.

Arquivos esperados: `departamentos.csv`, `disciplinas.csv`, `professores.csv`, `turmas-2020.csv` … `turmas-2026.csv`. São ignorados pelo Git e podem ser preparados em qualquer computador. Configure `CSV_DIR`; o layout versionado fica em `etl/config/csv-layout.json`. O launcher exige manifest completo, hashes e UTF-8 válido. O downloader recusa catálogos com mais de um recurso candidato por arquivo/ano e valida o cabeçalho antes de sobrescrever o arquivo. Mudanças oficiais de cabeçalho exigem atualizar o layout e regenerar os pipelines, sem adaptar silenciosamente posições de colunas. Se um download parar pela metade, prepare novamente: o preflight recusa arquivos que divergirem do manifest anterior.

## Executar

Configure `HOP_HOME` com a instalação local do Hop e execute `npm run etl:run -- --check` para verificar plugin, manifest, hashes e cabeçalhos sem iniciar a carga. Depois execute `npm run etl:run`. Para usar a interface gráfica, abra `hop-gui.bat` no Windows ou `hop-gui.sh` no Linux, cadastre um projeto com home na raiz do repositório e arquivo de configuração `etl/config/project-config.json`, configure um ambiente privado com base em `local.example.json` ou `aws.example.json`, e abra `etl/workflows/carga-completa.hwf`. O GUI executa diretamente os artefatos e não chama o preflight Node: confira os hashes pelo comando antes de abrir a carga.

Todos os caminhos internos usam `${PROJECT_HOME}`/`${CSV_DIR}`. Credenciais pertencem ao `.env` ou ao ambiente privado; as conexões versionadas contêm apenas referências a variáveis. `MONGO_URI` é usada pelas APIs e scripts; o launcher converte seu subconjunto suportado para as variáveis da conexão Hop. No GUI, configure `MONGO_HOST`, `MONGO_PORT`, `MONGO_DATABASE`, `MONGO_AUTH_DATABASE`, `MONGO_USER`, `MONGO_PASSWORD` e selecione `MONGO_CONNECTION=mongo` (local sem TLS), `mongo-tls` (TLS) ou `mongo-atlas` (SRV com TLS). A API pode usar uma URI diferente da raiz para separar escritor e leitor.

Os perfis Hop usam SCRAM-SHA-256, leitura PRIMARY e timeouts fixos. O launcher aceita `authSource` e `tls`/`ssl`; SRV autenticado exige `authSource` explícito. Opções fixas só são aceitas com o mesmo valor do perfil; opções não representadas são recusadas. Por exemplo, `replicaSet`, `tlsCAFile` ou outra preferência de leitura não são silenciosamente transportados ao driver Java. Variáveis Mongo derivadas conflitantes com a URI também causam erro. Para o leitor Hop, use um endpoint primário alcançável ou SRV apropriado e valide a topologia no ambiente. A API Node pode usar a URI completa do replica set. Certificados privados MongoDB precisam ser confiáveis no Java usado pelo Hop, além de qualquer CA configurada no Node.

O workflow termina a extração antes das dimensões e só executa a fato depois delas. Interrompe na primeira falha. As dimensões fazem UPSERT; a fato usa reconciliação transacional. Após a carga, execute `npm run dw:verify`.

Para separar a URI nativa da configuração Hop, defina `HOP_MONGO_URI`: o launcher usa essa URI quando preenchida e mantém a validação das opções suportadas. Com uma CA própria, configure `MONGO_TLS_CA` com o PEM público. O launcher valida a CA e usa `keytool` do JDK para criar um truststore PKCS12 temporário, removido ao encerrar; `HOP_JAVA_HOME` seleciona o JDK. O GUI precisa de seu próprio truststore Java. No ambiente EC2 preparado, mantenha `npm run aws:tunnel` aberto na porta local 27017, igual ao endereço `localhost:27017` anunciado pelo replica set, inclusive para a descoberta de membros pelo Hop.

## Verificar e alterar

`npm run etl:generate` regenera os artefatos a partir do layout CSV e dos SQLs `warehouse/load-*.sql`; `npm run lint` verifica se estão atualizados. Não altere SQL embutido no XML manualmente. `npm run test:integration` verifica as regras com bancos descartáveis; `npm run test:csv` carrega os dez arquivos oficiais num PostgreSQL embarcado, sem conexões externas. As regras de identidade, filtros e limitações estão em [docs/etl.md](../docs/etl.md) e [docs/star-schema.md](../docs/star-schema.md).
