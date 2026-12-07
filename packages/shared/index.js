// Valores literais do dump oficial; não traduzir valores persistidos.
export const FORMACOES = ['Graduação', 'Especialização', 'Mestrado', 'Doutorado'];
export const JORNADAS = ['20h', '40h', 'DE'];
export const GRAUS = ['Bacharelado', 'Licenciatura Plena'];
export const TURNOS = ['Matutino', 'Vespertino', 'Noturno', 'Turno Indefinido'];
export const NIVEIS = ['Graduação', 'Mestrado', 'Doutorado', 'Lato'];
export const STATUS_ESTUDANTE = ['Ativo', 'Cancelada', 'Formando', 'Graduado'];

/** Canonical finite JSON number/string using PostgreSQL NUMERIC(13,0) rounding. */
export function normalizeCpf(value) {
  if ((typeof value !== 'number' && typeof value !== 'string')
    || (typeof value === 'number' && !Number.isFinite(value))) {
    throw new TypeError('CPF deve ser um número finito ou um texto numérico.');
  }
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(String(value).trim());
  if (!match) throw new TypeError('CPF deve usar formato numérico decimal ou exponencial.');

  const [, sign, integer = '', fraction = '', leadingFraction = '', exponent = '0'] = match;
  const fractional = leadingFraction || fraction;
  const power = Number(exponent);
  // PostgreSQL bounds exponent parsing before applying the domain's scale.
  if (Math.abs(power) > 1073741823) {
    throw new RangeError('CPF excede os limites do formato NUMERIC do PostgreSQL.');
  }
  const digits = integer + fractional;
  const firstSignificant = digits.search(/[1-9]/);
  if (firstSignificant < 0) return '0';
  const significant = digits.slice(firstSignificant);
  // Huge exponents are classified without constructing huge strings or powers.
  const decimalPosition = integer.length + power - firstSignificant;
  if (decimalPosition < 0) return '0';
  if (decimalPosition > 13) throw new RangeError('CPF excede a precisão de NUMERIC(13,0).');

  const whole = significant.slice(0, decimalPosition).padEnd(decimalPosition, '0') || '0';
  const roundsUp = decimalPosition < significant.length && significant[decimalPosition] >= '5';
  const rounded = (BigInt(whole) + (roundsUp ? 1n : 0n)).toString();
  if (rounded.length > 13) throw new RangeError('CPF excede NUMERIC(13,0) após arredondamento.');
  return sign === '-' && rounded !== '0' ? `-${rounded}` : rounded;
}
