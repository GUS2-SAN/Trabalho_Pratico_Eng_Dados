"""Rebuild Mongo's seed from INSERT/UPDATE statements in the official teaching dump.

This is a parser for this supplied artifact, not an arbitrary SQL interpreter.
It fails on unknown statements/column counts rather than inventing data.
"""
from pathlib import Path
import re, json, hashlib, csv, io, datetime

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'database/relational/universidade.sql'
text = SOURCE.read_text(encoding='utf-8')
columns = {
    'usuario': 'cpf nome data_nascimento email telefone login senha',
    'professor': 'mat_professor cpf departamento formacao data_admissao tipo_jornada_trabalho salario',
    'departamento': 'cod_depto nome chefe orcamento comissal',
    'curso': 'idcurso nome grau turno campus nivel',
    'estudante': 'mat_estudante cpf mc ano_ingresso',
    'vinculo': 'idvinculo mat_estudante curso data_entrada status data_saida',
    'projeto': 'id_projeto descricao', 'plano': 'id_projeto mat_professor mat_estudante ano',
    'disciplina': 'cod_disc nome pre_req creditos depto_responsavel',
    'semestre': 'ano semestre data_inicio data_fom', 'sala': 'id_sala descricao',
    'horario': 'id_horario dia slot', 'turma': 'id_turma cod_disc numero ano semestre',
    'leciona': 'id_turma mat_professor', 'alocacao': 'id_turma id_horario id_sala',
    'cursa': 'mat_estudante id_turma nota'
}
plural = dict(zip(columns,['usuarios','professores','departamentos','cursos','estudantes','vinculos','projetos','planos','disciplinas','semestres','salas','horarios','turmas','leciona','alocacoes','cursa']))
rows = {name: [] for name in columns}

def tokenize(value):
    # Split only commas outside SQL string literals (array literals contain commas).
    tokens, start, quoted, index = [], 0, False, 0
    while index < len(value):
        if value[index] == "'":
            if quoted and index + 1 < len(value) and value[index + 1] == "'":
                index += 2
                continue
            quoted = not quoted
        elif value[index] == ',' and not quoted:
            tokens.append(value[start:index])
            start = index + 1
        index += 1
    tokens.append(value[start:])
    return tokens

def parse(value):
    value = value.strip()
    if value.upper() == 'NULL': return None
    if value.startswith("'"): return value[1:-1].replace("''", "'")
    return float(value) if '.' in value else int(value)

for match in re.finditer(r'INSERT\s+INTO\s+universidade\.(\w+)\s+VALUES\s*\((.*?)\)\s*;',text,re.I|re.S):
    name,body = match.groups()
    name = name.lower()
    fields = columns[name].split()
    values = [parse(value) for value in tokenize(body)]
    if len(fields) != len(values): raise ValueError(f'Column mismatch: {name}')
    row = dict(zip(fields,values))
    for field,value in row.items():
        if value is None: continue
        if field == 'cpf': row[field] = str(int(value))
        elif field.startswith('data_'):
            parts = [int(part) for part in value.replace('/','-').split('-')]
            row[field] = datetime.date(*parts).isoformat()
        elif field in ('email','telefone'):
            row[field] = next(csv.reader(io.StringIO(value[1:-1]),skipinitialspace=True))
        elif field == 'mc':
            from decimal import Decimal, ROUND_HALF_UP
            row[field] = int(Decimal(str(value)).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
    rows[name].append(row)
for match in re.finditer(r"UPDATE\s+universidade\.departamento\s+SET\s+chefe\s*=\s*'([^']+)'\s+WHERE\s+cod_depto\s*=\s*'([^']+)'\s*;",text,re.I):
    chefe,cod = match.groups()
    next(row for row in rows['departamento'] if row['cod_depto'] == cod)['chefe'] = chefe
for turma in rows['turma']:
    turma['professores'] = [row['mat_professor'] for row in rows['leciona'] if row['id_turma'] == turma['id_turma']]
    turma['matriculas'] = [{key: row[key] for key in ['mat_estudante','nota']} for row in rows['cursa'] if row['id_turma'] == turma['id_turma']]
result = { 'source': 'database/relational/universidade.sql', 'source_sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(), 'collections': {plural[name]: documents for name,documents in rows.items() if name not in ('leciona','cursa')} }
output = Path(__file__).with_name('seed-data.json')
output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print({name:len(documents) for name,documents in result['collections'].items()})
