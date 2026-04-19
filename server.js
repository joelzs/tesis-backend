const express = require('express');
const cors    = require('cors');
const { inicializarBD } = require('./database');
require('dotenv').config();

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/auth',  require('./routes/auth'));
app.use('/api/tesis', require('./routes/tesis'));

app.get('/', (req, res) => {
  res.json({ mensaje: 'Backend Sistema de Tesis UNESUM funcionando ✅', version: '1.0.0' });
});

const PORT = process.env.PORT || 4000;

inicializarBD().then(() => {
  app.listen(PORT, () => {
    console.log(`\n🚀 Servidor corriendo en http://localhost:${PORT}`);
    console.log(`\n📋 Endpoints:`);
    console.log(`   POST /api/auth/login`);
    console.log(`   POST /api/auth/registro`);
    console.log(`   GET  /api/auth/usuarios        (admin)`);
    console.log(`   POST /api/auth/usuarios        (admin)`);
    console.log(`   DELETE /api/auth/usuarios/:id  (admin)`);
    console.log(`   POST /api/tesis/subir`);
    console.log(`   GET  /api/tesis/mi-tesis`);
    console.log(`   GET  /api/tesis/por-fecha?fecha=YYYY-MM-DD`);
    console.log(`   GET  /api/tesis/pdf/:id`);
    console.log(`   GET  /api/tesis/pdf-admin/:id  (admin)`);
    console.log(`   GET  /api/tesis/todas          (admin)`);
    console.log(`   PUT  /api/tesis/:id/aprobar    (admin)`);
    console.log(`   PUT  /api/tesis/:id/rechazar   (admin)`);
    console.log(`\n🔑 Admin por defecto:`);
    console.log(`   Cédula:     0000000000`);
    console.log(`   Contraseña: admin1234\n`);
  });
});
