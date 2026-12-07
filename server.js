const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const ADMIN_EMAIL = "admin@admin.com";
const ADMIN_PASS = "12345";
const TOKEN_MAESTRO = process.env.API_TOKEN || "";

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

function crearTokenSesion() {
  return crypto.randomBytes(24).toString("hex");
}

function crearAdminBase() {
  return {
    id: "usr-admin-1",
    nombre: "Administrador",
    email: ADMIN_EMAIL,
    passwordHash: hashPassword(ADMIN_PASS),
    rol: "admin",
    creadoEn: new Date().toLocaleString("es-MX", { hour12: false })
  };
}

function cargarDB() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const adminBase = crearAdminBase();

  if (!fs.existsSync(DB_FILE)) {
    const inicial = {
      users: [adminBase],
      sessions: {},
      devices: [
        {
          id: "dev-demo-1",
          nombre: "Sensor Recipiente Principal",
          token: "TOKEN-INICIAL-AGUA-01",
          ownerId: "usr-admin-1",
          ownerEmail: ADMIN_EMAIL,
          vinculadoEn: new Date().toLocaleString("es-MX", { hour12: false }),
          ultimoEstado: null,
          historial: []
        }
      ]
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(inicial, null, 2));
    return inicial;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    const users = Array.isArray(parsed.users) ? parsed.users : [];

    // Elimina duplicados o cuentas previas con ADMIN_EMAIL y deja la cuenta admin limpia
    const otrosUsuarios = users.filter((u) => u && u.email !== ADMIN_EMAIL);
    otrosUsuarios.unshift(adminBase);

    const dbLimpia = {
      users: otrosUsuarios,
      sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
      devices: Array.isArray(parsed.devices) ? parsed.devices : []
    };

    fs.writeFileSync(DB_FILE, JSON.stringify(dbLimpia, null, 2));
    return dbLimpia;
  } catch {
    const respaldo = { users: [adminBase], sessions: {}, devices: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(respaldo, null, 2));
    return respaldo;
  }
}

function guardarDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

let db = cargarDB();

function obtenerUsuarioAutenticado(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !db.sessions[token]) return null;
  const userId = db.sessions[token];
  return db.users.find((u) => u.id === userId) || null;
}

function requerirAuth(req, res, next) {
  const user = obtenerUsuarioAutenticado(req);
  if (!user) {
    return res.status(401).json({ ok: false, error: "Sesión no válida o expirada" });
  }
  req.user = user;
  next();
}

// Registro de usuario (siempre rol 'usuario')
app.post("/api/registro", (req, res) => {
  const { nombre, email, password } = req.body || {};
  const correoLimpio = String(email || "").trim().toLowerCase();
  const claveLimpia = String(password || "");
  const nombreLimpio = String(nombre || "").trim() || correoLimpio.split("@")[0];

  if (!correoLimpio || !claveLimpia) {
    return res.status(400).json({ ok: false, error: "Ingresa correo y contraseña" });
  }

  if (correoLimpio === ADMIN_EMAIL) {
    return res.status(403).json({ ok: false, error: "Ese correo es exclusivo para iniciar sesión como administrador" });
  }

  if (claveLimpia.length < 4) {
    return res.status(400).json({ ok: false, error: "La contraseña debe tener al menos 4 caracteres" });
  }

  const existe = db.users.some((u) => u.email === correoLimpio);
  if (existe) {
    return res.status(409).json({ ok: false, error: "Ese correo ya está registrado" });
  }

  const nuevoUsuario = {
    id: `usr-${crypto.randomBytes(6).toString("hex")}`,
    nombre: nombreLimpio,
    email: correoLimpio,
    passwordHash: hashPassword(claveLimpia),
    rol: "usuario",
    creadoEn: new Date().toLocaleString("es-MX", { hour12: false })
  };

  db.users.push(nuevoUsuario);
  const sessionToken = crearTokenSesion();
  db.sessions[sessionToken] = nuevoUsuario.id;
  guardarDB(db);

  return res.status(201).json({
    ok: true,
    token: sessionToken,
    usuario: {
      id: nuevoUsuario.id,
      nombre: nuevoUsuario.nombre,
      email: nuevoUsuario.email,
      rol: nuevoUsuario.rol
    }
  });
});

// Inicio de sesión
app.post("/api/login", (req, res) => {
  const { email, password } = req.body || {};
  const correoLimpio = String(email || "").trim().toLowerCase();
  const claveLimpia = String(password || "");
  const claveHash = hashPassword(claveLimpia);

  // Asegura que el admin siempre tenga credenciales exactas
  if (correoLimpio === ADMIN_EMAIL && claveLimpia === ADMIN_PASS) {
    let adminUser = db.users.find((u) => u.email === ADMIN_EMAIL);
    if (!adminUser) {
      adminUser = crearAdminBase();
      db.users.unshift(adminUser);
    } else {
      adminUser.passwordHash = hashPassword(ADMIN_PASS);
      adminUser.rol = "admin";
    }
    const sessionToken = crearTokenSesion();
    db.sessions[sessionToken] = adminUser.id;
    guardarDB(db);

    return res.json({
      ok: true,
      token: sessionToken,
      usuario: {
        id: adminUser.id,
        nombre: adminUser.nombre,
        email: adminUser.email,
        rol: "admin"
      }
    });
  }

  const usuario = db.users.find((u) => u.email === correoLimpio && u.passwordHash === claveHash);
  if (!usuario) {
    return res.status(401).json({ ok: false, error: "Correo o contraseña incorrectos" });
  }

  const rolFinal = usuario.email === ADMIN_EMAIL ? "admin" : "usuario";
  usuario.rol = rolFinal;

  const sessionToken = crearTokenSesion();
  db.sessions[sessionToken] = usuario.id;
  guardarDB(db);

  return res.json({
    ok: true,
    token: sessionToken,
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      email: usuario.email,
      rol: rolFinal
    }
  });
});

// Vincular o agregar un sensor usando el token de la tarjeta
app.post("/api/dispositivos", requerirAuth, (req, res) => {
  const { nombre, token } = req.body || {};
  const tokenLimpio = String(token || "").trim();
  const nombreLimpio = String(nombre || "").trim() || `Sensor (${tokenLimpio.slice(0, 8)})`;

  if (!tokenLimpio) {
    return res.status(400).json({ ok: false, error: "Debes ingresar el token de la tarjeta" });
  }

  let dispositivo = db.devices.find((d) => d.token === tokenLimpio);

  if (dispositivo) {
    if (dispositivo.ownerId && dispositivo.ownerId !== req.user.id && req.user.rol !== "admin") {
      return res.status(403).json({ ok: false, error: "Este token ya pertenece a otro usuario" });
    }
    dispositivo.nombre = nombreLimpio;
    dispositivo.ownerId = req.user.id;
    dispositivo.ownerEmail = req.user.email;
  } else {
    dispositivo = {
      id: `dev-${crypto.randomBytes(6).toString("hex")}`,
      nombre: nombreLimpio,
      token: tokenLimpio,
      ownerId: req.user.id,
      ownerEmail: req.user.email,
      vinculadoEn: new Date().toLocaleString("es-MX", { hour12: false }),
      ultimoEstado: null,
      historial: []
    };
    db.devices.push(dispositivo);
  }

  guardarDB(db);
  return res.status(201).json({ ok: true, dispositivo });
});

// Listar dispositivos del usuario (o todos si es admin)
app.get("/api/dispositivos", requerirAuth, (req, res) => {
  const lista =
    req.user.rol === "admin"
      ? db.devices
      : db.devices.filter((d) => d.ownerId === req.user.id);

  return res.json({ ok: true, dispositivos: lista });
});

// Recibir datos desde la tarjeta usando el token
app.post("/api/cambio", (req, res) => {
  const body = req.body || {};
  const tokenTarjeta = String(
    body.token ||
      body.device_token ||
      req.headers["x-token"] ||
      req.headers["x-device-token"] ||
      ""
  ).trim();

  if (TOKEN_MAESTRO && tokenTarjeta !== TOKEN_MAESTRO) {
    return res.status(401).json({ ok: false, error: "Token no autorizado" });
  }

  const { distancia_cm, nivel_cm, porcentaje, estado, altura_cm, nombre_sensor } = body;

  if (
    typeof distancia_cm !== "number" ||
    typeof nivel_cm !== "number" ||
    typeof porcentaje !== "number" ||
    !estado
  ) {
    return res.status(400).json({ ok: false, error: "Datos incompletos del sensor" });
  }

  let dispositivo = tokenTarjeta ? db.devices.find((d) => d.token === tokenTarjeta) : null;

  if (!dispositivo && tokenTarjeta) {
    dispositivo = {
      id: `dev-${crypto.randomBytes(6).toString("hex")}`,
      nombre: nombre_sensor ? String(nombre_sensor) : `Tarjeta ${tokenTarjeta.slice(0, 8)}`,
      token: tokenTarjeta,
      ownerId: null,
      ownerEmail: "Sin asignar (pendiente de vincular)",
      vinculadoEn: new Date().toLocaleString("es-MX", { hour12: false }),
      ultimoEstado: null,
      historial: []
    };
    db.devices.push(dispositivo);
  }

  if (!dispositivo && db.devices.length > 0) {
    dispositivo = db.devices[0];
  }

  if (!dispositivo) {
    return res.status(404).json({ ok: false, error: "No hay dispositivo registrado para ese token" });
  }

  const registro = {
    distancia_cm: Number(distancia_cm.toFixed(2)),
    nivel_cm: Number(nivel_cm.toFixed(2)),
    porcentaje: Number(porcentaje.toFixed(1)),
    altura_cm: typeof altura_cm === "number" ? Number(altura_cm.toFixed(1)) : null,
    estado: String(estado),
    hora: new Date().toLocaleTimeString("es-MX", { hour12: false })
  };

  dispositivo.ultimoEstado = registro;
  dispositivo.historial.push(registro);
  if (dispositivo.historial.length > 50) {
    dispositivo.historial.shift();
  }

  guardarDB(db);
  return res.json({ ok: true, mensaje: "Cambio registrado", dispositivoId: dispositivo.id });
});

// Consultar datos actuales e historial para la vista pública / dashboard
app.get("/api/datos", (req, res) => {
  const tokenConsulta = String(req.query.token || "").trim();
  const dispositivo = tokenConsulta
    ? db.devices.find((d) => d.token === tokenConsulta)
    : db.devices.find((d) => d.ultimoEstado) || db.devices[0] || null;

  return res.json({
    ok: true,
    actual: dispositivo ? dispositivo.ultimoEstado : null,
    historial: dispositivo ? dispositivo.historial : [],
    dispositivoId: dispositivo ? dispositivo.id : null
  });
});

// Panel administrador: usuarios registrados y dispositivos vinculados
app.get("/api/admin/resumen", requerirAuth, (req, res) => {
  if (req.user.rol !== "admin") {
    return res.status(403).json({ ok: false, error: "Acceso restringido a administradores" });
  }

  const usuarios = db.users.map((u) => {
    const dispositivosUsuario = db.devices.filter((d) => d.ownerId === u.id);
    return {
      id: u.id,
      nombre: u.nombre,
      email: u.email,
      rol: u.email === ADMIN_EMAIL ? "admin" : "usuario",
      creadoEn: u.creadoEn,
      dispositivos: dispositivosUsuario.map((d) => ({
        id: d.id,
        nombre: d.nombre,
        token: d.token,
        vinculadoEn: d.vinculadoEn,
        ultimoEstado: d.ultimoEstado
      }))
    };
  });

  return res.json({
    ok: true,
    usuarios,
    todosLosDispositivos: db.devices
  });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
