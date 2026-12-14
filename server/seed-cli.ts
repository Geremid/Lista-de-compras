import { openDb } from './db.ts';

// openDb crea el esquema y carga el catálogo inicial; es seguro repetirlo.
const path = process.env.DATABASE_PATH ?? 'data/pedidos.db';
openDb(path).close();
console.log(`Lugares de compra iniciales cargados en ${path}.`);
