/* Destructive only for the explicitly selected database. No server-wide commands. */
if (['admin','config','local'].includes(db.getName())) throw new Error('Escolha o database universidade, nunca admin/config/local.');
if (process.env.ALLOW_DATABASE_RESET !== 'true') throw new Error('Defina ALLOW_DATABASE_RESET=true para confirmar a reinicialização deste database.');
const base = process.env.NOSQL_SCRIPTS_DIR || 'database/nosql';
await load(`${base}/schema.js`);
const existingCollections = await db.getCollectionNames();
for (const name of ufsCollections) if (existingCollections.includes(name)) await db.getCollection(name).drop();
for (const file of ['01-collections.js','02-validators.js','03-indexes.js','04-seed.js','05-validation-tests.js']) await load(`${base}/${file}`);
