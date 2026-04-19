const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { pool } = require('../database');
require('dotenv').config();

// ── Validar cédula ecuatoriana (algoritmo oficial) ────────────────
function validarCedula(cedula) {
  if (!/^\d{10}$/.test(cedula)) return false;
  const prov = parseInt(cedula.substring(0, 2));
  if (prov < 1 || prov > 24) return false;
  if (parseInt(cedula[2]) >= 6) return false;
  const coef = [2,1,2,1,2,1,2,1,2];
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let v = parseInt(cedula[i]) * coef[i];
    if (v >= 10) v -= 9;
    suma += v;
  }
  const res = suma % 10;
  return (res === 0 ? 0 : 10 - res) === parseInt(cedula[9]);
}

// ── Middleware verificar token ────────────────────────────────────
function verificarAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token requerido' });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.rol !== 'admin') return res.status(403).json({ error: 'Solo administradores' });
    req.usuario = decoded;
    next();
  } catch {
    res.status(403).json({ error: 'Token inválido o expirado' });
  }
}

// ── POST /api/auth/login ──────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { cedula, password } = req.body;
  if (!cedula || !password)
    return res.status(400).json({ error: 'Cédula y contraseña son requeridas' });
  try {
    const result = await pool.query('SELECT * FROM usuarios WHERE cedula = $1', [cedula]);
    if (result.rows.length === 0)
      return res.status(401).json({ error: 'Usuario no encontrado' });
    const usuario = result.rows[0];
    const ok = await bcrypt.compare(password, usuario.password);
    if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });
    const token = jwt.sign(
      { id: usuario.id, cedula: usuario.cedula, rol: usuario.rol },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.json({
      token,
      usuario: { id: usuario.id, nombre: usuario.nombre, cedula: usuario.cedula, email: usuario.email, rol: usuario.rol }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

// ── POST /api/auth/registro ───────────────────────────────────────
router.post('/registro', async (req, res) => {
  const { cedula, nombre, email, password } = req.body;
  if (!cedula || !nombre || !password)
    return res.status(400).json({ error: 'Cédula, nombre y contraseña son requeridos' });
  if (!validarCedula(cedula))
    return res.status(400).json({ error: 'La cédula ingresada no es válida. Debe ser una cédula ecuatoriana de 10 dígitos.' });
  if (!email || !email.endsWith('@unesum.edu.ec'))
    return res.status(400).json({ error: 'Solo se permite el correo institucional @unesum.edu.ec' });
  try {
    const existe = await pool.query('SELECT id FROM usuarios WHERE cedula = $1', [cedula]);
    if (existe.rows.length > 0)
      return res.status(409).json({ error: 'Ya existe un usuario registrado con esa cédula' });
    const existeEmail = await pool.query('SELECT id FROM usuarios WHERE email = $1', [email.toLowerCase()]);
    if (existeEmail.rows.length > 0)
      return res.status(409).json({ error: 'Ya existe un usuario registrado con ese correo' });
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO usuarios (cedula, nombre, email, password, rol)
       VALUES ($1, $2, $3, $4, 'estudiante') RETURNING id, nombre, cedula, rol`,
      [cedula, nombre.trim(), email.toLowerCase(), hash]
    );
    res.status(201).json({ mensaje: 'Usuario registrado correctamente', usuario: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

// ── GET /api/auth/usuarios ────────────────────────────────────────
router.get('/usuarios', verificarAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.cedula, u.nombre, u.email, u.rol, u.created_at,
              t.estado as estado_tesis, t.titulo
       FROM usuarios u
       LEFT JOIN tesis t ON t.estudiante_id = u.id
       WHERE u.rol = 'estudiante'
       ORDER BY u.created_at DESC`
    );
    res.json({ usuarios: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Error al listar usuarios' });
  }
});

// ── POST /api/auth/usuarios ───────────────────────────────────────
router.post('/usuarios', verificarAdmin, async (req, res) => {
  const { cedula, nombre, email, password } = req.body;
  if (!cedula || !nombre || !password)
    return res.status(400).json({ error: 'Cédula, nombre y contraseña son requeridos' });
  if (!validarCedula(cedula))
    return res.status(400).json({ error: 'Cédula ecuatoriana inválida' });
  try {
    const existe = await pool.query('SELECT id FROM usuarios WHERE cedula = $1', [cedula]);
    if (existe.rows.length > 0)
      return res.status(409).json({ error: 'Ya existe un usuario con esa cédula' });
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO usuarios (cedula, nombre, email, password, rol)
       VALUES ($1, $2, $3, $4, 'estudiante') RETURNING id, nombre, cedula`,
      [cedula, nombre.trim(), email || '', hash]
    );
    res.status(201).json({ mensaje: 'Usuario creado', usuario: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Error al crear usuario' });
  }
});

// ── DELETE /api/auth/usuarios/:id ────────────────────────────────
router.delete('/usuarios/:id', verificarAdmin, async (req, res) => {
  try {
    const fs = require('fs');
    const tesis = await pool.query('SELECT ruta_pdf FROM tesis WHERE estudiante_id = $1', [req.params.id]);
    if (tesis.rows[0]?.ruta_pdf && fs.existsSync(tesis.rows[0].ruta_pdf))
      fs.unlinkSync(tesis.rows[0].ruta_pdf);
    await pool.query('DELETE FROM tesis WHERE estudiante_id = $1', [req.params.id]);
    await pool.query('DELETE FROM usuarios WHERE id = $1 AND rol = $2', [req.params.id, 'estudiante']);
    res.json({ mensaje: 'Usuario eliminado correctamente' });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar usuario' });
  }
});

module.exports = router;
