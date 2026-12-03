import Link from "next/link";

export default function NotFound() {
  return <main className="main-content"><p className="eyebrow">UFS · Engenharia de Dados</p><h1>Página não encontrada</h1><p>Escolha uma das partes do trabalho para continuar.</p><Link href="/relacional" className="button primary">Abrir dashboard</Link></main>;
}
