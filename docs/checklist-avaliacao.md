# Checklist da avaliação

Marque após executar no ambiente que será usado na apresentação.

- [ ] `npm install`, build, lint, testes e integração concluídos; [matriz de requisitos](requisitos.md) revisada.
- [ ] PostgreSQL da Parte 1 e DW acessíveis no AWS RDS; MongoDB acessível na AWS.
- [ ] Dump oficial restaurado com todas as tabelas, matrículas de sete caracteres e sequências ajustadas.
- [ ] APIs com health 200; interface mostra a parte correta e os nomes nas referências.
- [ ] CRUD completo de usuário, professor, turma e leciona; chave composta e erros de restrição demonstráveis.
- [ ] CRUD completo de usuário, estudante, curso e vínculo no MongoDB; alteração de chaves e SET NULL conferidos.
- [ ] Validators, índices, seed e auditoria de referências MongoDB executados; modo de transações conhecido.
- [ ] Dez CSVs oficiais preparados: unidades, componentes, docentes e turmas de 2020 a 2026; `CSV_DIR` e manifest conferidos.
- [ ] Projeto/ambiente Apache Hop, plugins e conexões configurados sem credenciais versionadas.
- [ ] `ufs_etl` possui somente as permissões necessárias; reset administrativo testado separadamente.
- [ ] DW vazio antes do ensaio; workflow nativo concluído com as três fontes e fato carregada após as dimensões.
- [ ] Registros criados no CRUD aparecem nas fontes e na integração correspondente; precedência e origem explicadas.
- [ ] Queries de validação sem duplicatas, FKs quebradas ou métricas incoerentes; notas nulas e dados indisponíveis tratados corretamente.
- [ ] Segunda carga mantém os resultados sem duplicação; efeito do grão turma/professor explicado.
- [ ] [Roteiro da demonstração](demo.md) ensaiado, com log Hop e consultas finais disponíveis.

AWS e execução nativa do Hop precisam de evidências próprias. Aprovação nos testes locais não marca esses itens automaticamente.
