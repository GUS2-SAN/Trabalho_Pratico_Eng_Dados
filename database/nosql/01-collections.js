await load(`${process.env.NOSQL_SCRIPTS_DIR || 'database/nosql'}/schema.js`);
const existingCollections = await db.getCollectionNames();
for (const name of ufsCollections) {
  if (!existingCollections.includes(name)) await db.createCollection(name);
}
print('Coleções universidade criadas.');
