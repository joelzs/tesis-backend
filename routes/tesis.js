const express  = require('express');
const router   = express.Router();
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const jwt      = require('jsonwebtoken');
const { pool } = require('../database');
require('dotenv').config();

// ── Middleware token (header o query param) ───────────────────────
function verificarToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = (authHeader && authHeader.split(' ')[1]) || req.query.token;
  if (!token) return res.status(401).json({ error: 'Token requerido' });
  try {
    req.usuario = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(403).json({ error: 'Token inválido o expirado' });
  }
}

function soloAdmin(req, res, next) {
  if (req.usuario.rol !== 'admin')
    return res.status(403).json({ error: 'Acceso solo para administradores' });
  next();
}

// ── Multer: guardar PDFs ──────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const folder = process.env.UPLOADS_FOLDER || 'uploads';
    if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
    cb(null, folder);
  },
  filename: (req, file, cb) => {
    const cedula = req.usuario?.cedula || 'unknown';
    const ext    = path.extname(file.originalname);
    cb(null, `${cedula}_${Date.now()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Solo se permiten archivos PDF'));
  }
});

// ── POST /api/tesis/subir ─────────────────────────────────────────
router.post('/subir', verificarToken, upload.single('pdf'), async (req, res) => {
  const { titulo, tutor } = req.body;
  if (!titulo || !tutor)
    return res.status(400).json({ error: 'Título y tutor son requeridos' });
  if (!req.file)
    return res.status(400).json({ error: 'Debes subir un archivo PDF' });
  try {
    const existente = await pool.query('SELECT id, ruta_pdf FROM tesis WHERE estudiante_id = $1', [req.usuario.id]);
    if (existente.rows.length > 0) {
      if (existente.rows[0].ruta_pdf && fs.existsSync(existente.rows[0].ruta_pdf))
        fs.unlinkSync(existente.rows[0].ruta_pdf);
      await pool.query(
        `UPDATE tesis SET titulo=$1, tutor=$2, ruta_pdf=$3, nombre_pdf=$4,
         estado='pendiente', comentario_rechazo=NULL, updated_at=NOW()
         WHERE estudiante_id=$5`,
        [titulo, tutor, req.file.path, req.file.originalname, req.usuario.id]
      );
    } else {
      await pool.query(
        `INSERT INTO tesis (estudiante_id, titulo, tutor, ruta_pdf, nombre_pdf, estado)
         VALUES ($1, $2, $3, $4, $5, 'pendiente')`,
        [req.usuario.id, titulo, tutor, req.file.path, req.file.originalname]
      );
    }
    res.json({ mensaje: 'Tesis enviada correctamente. En espera de revisión.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la tesis' });
  }
});

// ── GET /api/tesis/mi-tesis ───────────────────────────────────────
router.get('/mi-tesis', verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, u.nombre as estudiante_nombre
       FROM tesis t JOIN usuarios u ON t.estudiante_id = u.id
       WHERE t.estudiante_id = $1`, [req.usuario.id]
    );
    res.json({ tesis: result.rows.length > 0 ? result.rows[0] : null });
  } catch (err) {
    res.status(500).json({ error: 'Error al consultar la tesis' });
  }
});

// ── GET /api/tesis/por-fecha ──────────────────────────────────────
router.get('/por-fecha', async (req, res) => {
  const { fecha } = req.query;
  if (!fecha) return res.status(400).json({ error: 'Parámetro fecha requerido (YYYY-MM-DD)' });
  try {
    const result = await pool.query(
      `SELECT t.id, u.nombre, t.titulo, t.tutor,
              t.hora_sustentacion, t.fecha_sustentacion, t.nombre_pdf
       FROM tesis t JOIN usuarios u ON t.estudiante_id = u.id
       WHERE t.estado = 'aprobado' AND t.fecha_sustentacion = $1
       ORDER BY t.hora_sustentacion ASC`,
      [fecha]
    );
    res.json({ estudiantes: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Error al consultar sustentaciones' });
  }
});

// ── GET /api/tesis/pdf/:id (tablets, solo aprobadas) ─────────────
router.get('/pdf/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ruta_pdf, nombre_pdf FROM tesis WHERE id = $1 AND estado = 'aprobado'`,
      [req.params.id]
    );
    if (result.rows.length === 0)
      return res.status(404).json({ error: 'PDF no encontrado o no aprobado' });
    const ruta = result.rows[0].ruta_pdf;
    if (!fs.existsSync(ruta))
      return res.status(404).json({ error: 'Archivo no encontrado en el servidor' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${result.rows[0].nombre_pdf}"`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(ruta).pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'Error al servir el PDF' });
  }
});

// ── GET /api/tesis/pdf-admin/:id (admin, cualquier estado) ───────
router.get('/pdf-admin/:id', verificarToken, soloAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ruta_pdf, nombre_pdf FROM tesis WHERE id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0)
      return res.status(404).json({ error: 'Tesis no encontrada' });
    const ruta = result.rows[0].ruta_pdf;
    if (!ruta || !fs.existsSync(ruta))
      return res.status(404).json({ error: 'Archivo PDF no encontrado en el servidor' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${result.rows[0].nombre_pdf}"`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(ruta).pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'Error al servir el PDF' });
  }
});

// ── GET /api/tesis/todas (admin) ──────────────────────────────────
router.get('/todas', verificarToken, soloAdmin, async (req, res) => {
  const { estado } = req.query;
  try {
    let query = `SELECT t.*, u.nombre as estudiante_nombre, u.cedula
                 FROM tesis t JOIN usuarios u ON t.estudiante_id = u.id`;
    const params = [];
    if (estado && estado !== 'todos') { query += ' WHERE t.estado = $1'; params.push(estado); }
    query += ' ORDER BY t.created_at DESC';
    const result = await pool.query(query, params);
    res.json({ tesis: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Error al listar tesis' });
  }
});

// ── PUT /api/tesis/:id/aprobar (admin) ────────────────────────────
router.put('/:id/aprobar', verificarToken, soloAdmin, async (req, res) => {
  const { fecha_sustentacion, hora_sustentacion } = req.body;
  if (!fecha_sustentacion || !hora_sustentacion)
    return res.status(400).json({ error: 'Fecha y hora son requeridas' });
  try {
    await pool.query(
      `UPDATE tesis SET estado='aprobado', fecha_sustentacion=$1,
       hora_sustentacion=$2, comentario_rechazo=NULL, updated_at=NOW()
       WHERE id=$3`,
      [fecha_sustentacion, hora_sustentacion, req.params.id]
    );
    res.json({ mensaje: 'Tesis aprobada y fecha asignada correctamente' });
  } catch (err) {
    res.status(500).json({ error: 'Error al aprobar la tesis' });
  }
});

// ── PUT /api/tesis/:id/rechazar (admin) ───────────────────────────
router.put('/:id/rechazar', verificarToken, soloAdmin, async (req, res) => {
  const { comentario } = req.body;
  if (!comentario) return res.status(400).json({ error: 'El comentario de rechazo es obligatorio' });
  try {
    await pool.query(
      `UPDATE tesis SET estado='rechazado', comentario_rechazo=$1,
       fecha_sustentacion=NULL, hora_sustentacion=NULL, updated_at=NOW()
       WHERE id=$2`,
      [comentario, req.params.id]
    );
    res.json({ mensaje: 'Tesis rechazada. El estudiante será notificado.' });
  } catch (err) {
    res.status(500).json({ error: 'Error al rechazar la tesis' });
  }
});

module.exports = router;
