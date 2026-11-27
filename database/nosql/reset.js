/* Destructive only for the explicitly selected database. No server-wide commands. */
if (['admin','config','local'].includes(db.getName())) throw new Error('Escolha o database universidade, nunca admin/config/local.');
if (process.env.ALLOW_DATABASE_RESET !== 'true') throw new Error('Defina ALLOW_DATABASE_RESET=true para confirmar a reinicialização deste database.');
const base = process.env.NOSQL_SCRIPTS_DIR || 'database/nosql';
load(`${base}/schema.js`);
for (const name of ufsCollections) if (db.getCollectionNames().includes(name)) db.getCollection(name).drop();
for (const file of ['01-collections.js','02-validators.js','03-indexes.js','04-seed.js','05-validation-tests.js']) load(`${base}/${file}`);
