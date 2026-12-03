import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import pg from 'pg';

function client(prefix,{admin=false}={}) {
 const env=process.env;
 const ssl=env[`${prefix}_SSL`]==='true' ? {rejectUnauthorized:true,...(env[`${prefix}_SSL_CA`]?{ca:readFileSync(env[`${prefix}_SSL_CA`],'utf8')}:{})} : false;
 return new pg.Client({host:env[`${prefix}_HOST`]||'localhost',port:Number(env[`${prefix}_PORT`]||(prefix==='DW'?5433:5432)),database:env[`${prefix}_DB`]||env[`${prefix}_DATABASE`]||(prefix==='DW'?'universidade_dw':'universidade'),user:(admin?env[`${prefix}_ADMIN_USER`]:undefined)||env[`${prefix}_USER`]||(prefix==='DW'?'ufs_etl':'ufs'),password:(admin?env[`${prefix}_ADMIN_PASSWORD`]:undefined)||env[`${prefix}_PASSWORD`]||undefined,ssl,connectionTimeoutMillis:10000});
}

const action=process.argv[2];
const sqlActions={
 'relational-reset':['PG_SOURCE',['database/relational/bootstrap.sql','database/relational/universidade.sql','database/relational/post-restore.sql']],
 'relational-verify':['PG_SOURCE',['database/relational/verification.sql']],
 'dw-reset':['DW',['warehouse/schema.sql','warehouse/staging.sql','warehouse/reset.sql']],
 'dw-verify':['DW',['warehouse/validation.sql']]
};
if (sqlActions[action]) {
 const [prefix,files]=sqlActions[action];const db=client(prefix,{admin:action==='dw-reset'});
 try {
  await db.connect();
  for(const file of files){const result=await db.query(await readFile(file,'utf8'));console.log(file);for(const r of Array.isArray(result)?result:[result])if(r.rows?.length)console.table(r.rows);}
 }finally{await db.end();}
}else if(['nosql-reset','nosql-verify'].includes(action)){
 const {resetNoSql,verifyNoSql}=await import('./nosql-admin.mjs');
 try{
  await mongoose.connect(process.env.MONGO_URI||'mongodb://localhost:27017/universidade',{serverSelectionTimeoutMS:10000,autoIndex:false});
  const db=mongoose.connection.db;
  if(['admin','config','local'].includes(db.databaseName))throw new Error('Selecione o database acadêmico, nunca admin/config/local.');
  if(action==='nosql-reset'){process.env.ALLOW_DATABASE_RESET='true';await resetNoSql(db);}
  await verifyNoSql(db);
 }finally{await mongoose.disconnect();}
}else{throw new Error('Ação de banco desconhecida. Use os scripts npm documentados.');}
