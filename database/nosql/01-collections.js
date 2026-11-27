load(`${process.env.NOSQL_SCRIPTS_DIR || 'database/nosql'}/schema.js`);
for (const name of ufsCollections) {
  if (!db.getCollectionNames().includes(name)) db.createCollection(name);
}
print('Coleções universidade criadas.');
