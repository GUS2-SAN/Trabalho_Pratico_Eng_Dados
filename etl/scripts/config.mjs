import 'dotenv/config';
import { readFileSync } from 'node:fs';
import pg from 'pg';

export function pgConfig(prefix,{admin=false}={}) {
  const env=process.env;
  const ssl=env[`${prefix}_SSL`]==='true' ? {rejectUnauthorized:true,...(env[`${prefix}_SSL_CA`]?{ca:readFileSync(env[`${prefix}_SSL_CA`],'utf8')}:{})} : false;
  return {host:env[`${prefix}_HOST`]||'localhost',port:Number(env[`${prefix}_PORT`]||(prefix==='DW'?5433:5432)),database:env[`${prefix}_DB`]||env[`${prefix}_DATABASE`]||(prefix==='DW'?'universidade_dw':'universidade'),user:(admin?env[`${prefix}_ADMIN_USER`]:undefined)||env[`${prefix}_USER`]||(prefix==='DW'?'ufs_etl':'ufs'),password:(admin?env[`${prefix}_ADMIN_PASSWORD`]:undefined)||env[`${prefix}_PASSWORD`]||undefined,ssl,connectionTimeoutMillis:10000};
}
export function client(prefix,options) { return new pg.Client(pgConfig(prefix,options)); }
