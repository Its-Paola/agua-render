const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const TOKEN_ESPERADO = process.env.API_TOKEN || "MI_TOKEN_SECRETO_123";

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

let ultimoEstado = null;
const historial = [];
const MAX_HISTORIAL = 50;

app.post("/api/cambio", (req, res) => {
  const tokenRecibido = req.header("x-token") || (req.body && req.body.token);

  if (!tokenRecibido || tokenRecibido !== TOKEN_ESPERADO) {
    return res.status(401).json({ ok: false, error: "Token invalido o faltante" });
  }

  const { distancia_cm, nivel_cm, porcentaje, estado, altura_cm } = req.body || {};

  if (
    typeof distancia_cm !== "number" ||
    typeof nivel_cm !== "number" ||
    typeof porcentaje !== "number" ||
    !estado
  ) {
    return res.status(400).json({ ok: false, error: "Datos incompletos" });
  }

  const horaActual = new Date().toLocaleTimeString("es-MX", { hour12: false });

  const registro = {
    distancia_cm: Number(distancia_cm.toFixed(2)),
    nivel_cm: Number(nivel_cm.toFixed(2)),
    porcentaje: Number(porcentaje.toFixed(1)),
    altura_cm: typeof altura_cm === "number" ? Number(altura_cm.toFixed(1)) : null,
    estado: String(estado),
    hora: horaActual
  };

  ultimoEstado = registro;
  historial.push(registro);
  if (historial.length > MAX_HISTORIAL) {
    historial.shift();
  }

  return res.json({ ok: true, mensaje: "Cambio registrado" });
});

app.get("/api/datos", (req, res) => {
  res.json({ actual: ultimoEstado, historial });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
