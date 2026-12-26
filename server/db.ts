import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'

export const day=86400000
export const limits={
  trial:{teachers:1,groups:1,students:15,tasks:3},
  solo:{teachers:1,groups:5,students:40,tasks:50},
  school:{teachers:20,groups:200,students:40,tasks:500}
}
export type Plan=keyof typeof limits
export type Org={id:number,name:string,plan:Plan,until:number}
export type Teacher={id:number,name:string,email:string,role:'owner'|'teacher'}
export type Group={id:number,name:string,code:string,open:number,archived:number,created:number,tasks:string}

const schema=`
  CREATE TABLE orgs(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    plan TEXT NOT NULL CHECK(plan IN ('trial','solo','school')), until INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE teachers(
    id INTEGER PRIMARY KEY AUTOINCREMENT, org INTEGER NOT NULL REFERENCES orgs ON DELETE CASCADE,
    name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('owner','teacher'))
  ) STRICT;
  CREATE INDEX staff ON teachers(org);
  CREATE TABLE groups(
    id INTEGER PRIMARY KEY AUTOINCREMENT, org INTEGER NOT NULL REFERENCES orgs ON DELETE CASCADE,
    name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, open INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, tasks TEXT NOT NULL
  ) STRICT;
  CREATE INDEX classes ON groups(org,archived);
  CREATE TABLE students(
    id INTEGER PRIMARY KEY AUTOINCREMENT, grp INTEGER NOT NULL REFERENCES groups ON DELETE CASCADE,
    nick TEXT NOT NULL, normalized TEXT NOT NULL, key TEXT NOT NULL,
    created INTEGER NOT NULL, lastSeen INTEGER NOT NULL, UNIQUE(grp,normalized)
  ) STRICT;
  CREATE TABLE sessions(
    hash TEXT PRIMARY KEY, expires INTEGER NOT NULL,
    teacher INTEGER REFERENCES teachers ON DELETE CASCADE,
    student INTEGER REFERENCES students ON DELETE CASCADE,
    CHECK((teacher IS NULL) != (student IS NULL))
  ) STRICT;
  CREATE INDEX teacher_sessions ON sessions(teacher);
  CREATE INDEX student_sessions ON sessions(student);
  CREATE INDEX expiry ON sessions(expires);
  CREATE TABLE attempts(
    id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES students ON DELETE CASCADE,
    task TEXT NOT NULL, source TEXT NOT NULL, ok INTEGER NOT NULL, stars INTEGER NOT NULL,
    energy REAL NOT NULL, ops INTEGER NOT NULL, passed INTEGER NOT NULL, total INTEGER NOT NULL,
    error TEXT NOT NULL, engine INTEGER NOT NULL, created INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX history ON attempts(student,task,id DESC);
  CREATE INDEX scores ON attempts(student,task,ok DESC,stars DESC,energy,ops,id DESC);
  CREATE TABLE invoices(
    id INTEGER PRIMARY KEY, org INTEGER NOT NULL REFERENCES orgs ON DELETE CASCADE,
    plan TEXT NOT NULL, company TEXT NOT NULL, inn TEXT NOT NULL, contact TEXT NOT NULL,
    comment TEXT NOT NULL, created INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','sent','paid','cancelled'))
  ) STRICT;
  PRAGMA user_version=1;
`
// Each step upgrades a database made by the previous release.
const upgrades=[schema,`
  CREATE TABLE tasks(
    id INTEGER PRIMARY KEY AUTOINCREMENT, org INTEGER NOT NULL REFERENCES orgs ON DELETE CASCADE,
    data TEXT NOT NULL, solution TEXT NOT NULL, created INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX shelf ON tasks(org);
  PRAGMA user_version=2;
`]

export function transaction<T>(db:DatabaseSync,fn:()=>T){
  db.exec('BEGIN IMMEDIATE')
  try{
    const result=fn()
    db.exec('COMMIT')
    return result
  }catch(e){
    db.exec('ROLLBACK')
    throw e
  }
}

export function database(file:string|DatabaseSync){
  if(typeof file==='string'&&file!==':memory:')mkdirSync(dirname(file),{recursive:true})
  const db=typeof file==='string'?new DatabaseSync(file):file
  try{
    db.exec('PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL')
    transaction(db,()=>{
      const version=Number(db.prepare('PRAGMA user_version').get()!.user_version)
      if(version>upgrades.length)throw new Error('База создана более новой версией FORK Класс')
      for(const sql of upgrades.slice(version))db.exec(sql)
    })
    return db
  }catch(e){
    if(typeof file==='string')db.close()
    throw e
  }
}
