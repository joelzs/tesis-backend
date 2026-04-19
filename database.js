const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     process.env.DB_PORT,
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function inicializarBD() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS usuarios (
        id         SERIAL PRIMARY KEY,
        cedula     VARCHAR(10) UNIQUE NOT NULL,
        nombre     VARCHAR(150) NOT NULL,
        email      VARCHAR(150),
        password   VARCHAR(200) NOT NULL,
        rol        VARCHAR(20) DEFAULT 'estudiante',
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tesis (
        id                 SERIAL PRIMARY KEY,
        estudiante_id      INTEGER REFERENCES usuarios(id),
        titulo             VARCHAR(300) NOT NULL,
        tutor              VARCHAR(150) NOT NULL,
        ruta_pdf           VARCHAR(300),
        nombre_pdf         VARCHAR(200),
        estado             VARCHAR(20) DEFAULT 'pendiente',
        comentario_rechazo TEXT,
        fecha_sustentacion DATE,
        hora_sustentacion  TIME,
        created_at         TIMESTAMP DEFAULT NOW(),
        updated_at         TIMESTAMP DEFAULT NOW()
      );
    `);

    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('admin1234', 10);
    await client.query(`
      INSERT INTO usuarios (cedula, nombre, email, password, rol)
      VALUES ('0000000000', 'Administrador UNESUM', 'admin@unesum.edu.ec', $1, 'admin')
      ON CONFLICT (cedula) DO NOTHING;
    `, [hash]);

    console.log('✅ Base de datos lista');
  } catch (err) {
    console.error('❌ Error inicializando BD:', err.message);
  } finally {
    client.release();
  }
}

module.exports = { pool, inicializarBD };
