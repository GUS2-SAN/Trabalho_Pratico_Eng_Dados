await load(`${process.env.NOSQL_SCRIPTS_DIR || 'database/nosql'}/schema.js`);
for (const [name,validator] of Object.entries(ufsValidators)) {
  assert.commandWorked(await db.runCommand({ collMod: name, validator, validationLevel: 'strict', validationAction: 'error' }));
}
print('Validators estritos instalados para todas as coleções.');
