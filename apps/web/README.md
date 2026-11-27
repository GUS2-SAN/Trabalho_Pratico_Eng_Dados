# Interface acadêmica

Next.js 16, React 19 e TypeScript. A interface tem rotas próprias para cada parte:

- `/relacional`: usuários, professores, turmas e Leciona.
- `/nosql`: usuários, estudantes, cursos e vínculos.
- `/dw`: roteiro da integração no Apache Hop.

Na raiz, execute `npm install`, copie `.env.example` desta pasta para `.env.local` e use `npm run dev`. Apenas o servidor Next acessa `RELATIONAL_API_URL` e `NOSQL_API_URL`; as conexões dos bancos pertencem às APIs.

Todos os CRUDs têm consulta individual, inclusão, edição, exclusão confirmada, busca local, atualização da listagem e mensagens de resultado. As referências usam selects com nomes; Leciona mantém as duas chaves na URL e permite alterar ambas na edição. O período da turma é selecionado como par ano/semestre. As senhas são preservadas quando a edição deixa esse campo vazio e não aparecem na leitura.

Os cartões do dashboard consultam `/stats`; o estado online/offline consulta `/health` das APIs. Nenhum dado demonstrativo é apresentado como contagem real.

Validação: `npm run build -w @ufs/web`, `npm run lint -w @ufs/web`, `npm run test -w @ufs/web`. Os testes verificam a separação das partes, chave composta, serialização dos arrays e nulos e preservação de senha.
