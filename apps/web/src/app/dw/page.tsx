import { Shell } from "@/components/Shell";
import { demoEnvironmentLabel } from "@/lib/demo-environment";

export default async function Warehouse() {
  const environmentLabel = await demoEnvironmentLabel();

  return (
    <Shell mode="relacional" current="dw" environmentLabel={environmentLabel}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Parte 3 · Integração de dados</p>
          <h1>Das três fontes<br />ao esquema estrela.</h1>
          <p>Esta página apresenta o roteiro da integração. Consulte os resultados reais e a disponibilidade do DW no cliente PostgreSQL, usando as consultas de validação.</p>
        </div>
      </div>
      <div className="pipeline-chain">PostgreSQL + MongoDB + CSV UFS &nbsp; → &nbsp; Staging &nbsp; → &nbsp; Dimensões &nbsp; → &nbsp; Fato turma</div>
      <div className="warehouse-grid">
        <section className="warehouse-step">
          <span className="section-kicker">Preparação</span>
          <h2>Fontes disponíveis</h2>
          <p>Confirme as conexões, a pasta dos CSVs oficiais e o usuário de integração antes da carga.</p>
        </section>
        <section className="warehouse-step">
          <span className="section-kicker">Execução</span>
          <h2>Workflow completo</h2>
          <p>Com o DW vazio, o Apache Hop extrai as três fontes, normaliza os dados e carrega as dimensões antes da fato.</p>
        </section>
        <section className="warehouse-step">
          <span className="section-kicker">Validação</span>
          <h2>Métricas verificáveis</h2>
          <p>Confira matriculados, média das notas, aprovados e reprovados. Sem notas disponíveis, as métricas de notas ficam NULL. Deduplique por turma antes de somar matrículas de ofertas com vários professores.</p>
        </section>
      </div>
      <section className="panel" style={{ marginTop: "1.5rem" }}>
        <div className="panel-header"><h2>Roteiro da demonstração</h2></div>
        <div className="panel-content">
          <aside className="info-card" aria-labelledby="reset-warning">
            <h2 id="reset-warning">Confirme o destino antes do reset</h2>
            <p>
              <strong>Perfil da interface: {environmentLabel}.</strong> O reset apaga os dados do DW apontado pelo <code>.env</code> da raiz.
              Confira <code>DW_HOST</code>, <code>DW_PORT</code> e <code>DW_DATABASE</code> antes de executar o comando,
              exclusivamente no banco de ensaio autorizado para esta demonstração.
            </p>
          </aside>
          <code className="code-line">npm run dw:reset</code>
          <p className="muted">Depois do reset, abra o workflow versionado em <code>etl/workflows</code> no Apache Hop. Execute a carga completa e as consultas de <code>warehouse/validation.sql</code>.</p>
          <ul className="docs-list">
            <li><code>docs/demo.md</code> — sequência completa da avaliação.</li>
            <li><code>docs/star-schema.md</code> — grão, dimensões, métricas e origem dos dados.</li>
            <li><code>docs/etl.md</code> — filtros, normalização, precedência e deduplicação.</li>
          </ul>
        </div>
      </section>
    </Shell>
  );
}
