
import { Pool } from 'pg';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, createHmac } from 'node:crypto';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET mancante o troppo corta.');
}

if (!process.env.OWNER_PASSWORD_HASH?.startsWith('$2')) {
  throw new Error('OWNER_PASSWORD_HASH mancante o non valido.');
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL mancante.');
}

if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(helmet());
app.use(express.json({ limit: '1mb' }));

// Configurazione Gemini
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

// Connessione PostgreSQL Neon
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

// Configurazione sessioni
const SESSION_DURATION_DAYS = 30;
const MAX_SESSIONS = 2;
const COOKIE_NAME = 'smartcalendar_session';

function hashToken(token) {
  return createHmac('sha256', process.env.SESSION_SECRET)
    .update(token)
    .digest('hex');
}

function getCookie(req) {
  const cookies = req.headers.cookie || '';

  for (const part of cookies.split(';')) {
    const [name, ...value] = part.trim().split('=');

    if (name === COOKIE_NAME) {
      return value.join('=');
    }
  }

  return null;
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/'
  });
}

// Limite tentativi di accesso
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Troppi tentativi. Riprova tra 15 minuti.'
  }
});

// LOGIN
app.post('/api/auth/login', loginLimiter, async (req, res) => {
  try {
    const { password, deviceName } = req.body;

    if (typeof password !== 'string' || !password || password.length > 200) {
      return res.status(400).json({
        error: 'Password non valida.'
      });
    }

    const passwordCorretta = await bcrypt.compare(
      password,
      process.env.OWNER_PASSWORD_HASH
    );

    if (!passwordCorretta) {
      return res.status(401).json({
        error: 'Password errata.'
      });
    }

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('smartcalendar_sessions'))"
      );

      await client.query(
        'DELETE FROM app_sessions WHERE expires_at <= NOW()'
      );

      const sessions = await client.query(
        'SELECT id FROM app_sessions ORDER BY created_at ASC'
      );

      if (sessions.rowCount >= MAX_SESSIONS) {
        await client.query('ROLLBACK');

        return res.status(403).json({
          error: 'Hai già raggiunto il limite di due dispositivi autorizzati.'
        });
      }

      const token = randomBytes(32).toString('hex');
      const tokenHash = hashToken(token);

      const nomeDispositivo =
        typeof deviceName === 'string' && deviceName.trim()
          ? deviceName.trim().slice(0, 60)
          : 'Dispositivo';

      await client.query(
        `INSERT INTO app_sessions
          (token_hash, device_name, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 days')`,
        [tokenHash, nomeDispositivo]
      );

      await client.query('COMMIT');

      setSessionCookie(res, token);

      res.json({
        success: true,
        deviceName: nomeDispositivo
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('ERRORE LOGIN:', error.message);

    res.status(500).json({
      error: 'Impossibile completare l’accesso.'
    });
  }
});

// VERIFICA SESSIONE
async function requireAuth(req, res, next) {
  try {
    const token = getCookie(req);

    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(401).json({
        error: 'Accesso richiesto.'
      });
    }

    const result = await pool.query(
      `SELECT id, device_name
       FROM app_sessions
       WHERE token_hash = $1 AND expires_at > NOW()`,
      [hashToken(token)]
    );

    if (result.rowCount === 0) {
      clearSessionCookie(res);

      return res.status(401).json({
        error: 'Sessione scaduta. Accedi nuovamente.'
      });
    }

    req.sessionId = result.rows[0].id;
    req.deviceName = result.rows[0].device_name;

    next();
  } catch (error) {
    console.error('ERRORE AUTENTICAZIONE:', error.message);

    res.status(500).json({
      error: 'Errore durante la verifica della sessione.'
    });
  }
}

// CONTROLLO ACCESSO
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    deviceName: req.deviceName
  });
});

// LOGOUT
app.post('/api/auth/logout', requireAuth, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM app_sessions WHERE id = $1',
      [req.sessionId]
    );

    clearSessionCookie(res);

    res.json({ success: true });
  } catch (error) {
    console.error('ERRORE LOGOUT:', error.message);

    res.status(500).json({
      error: 'Impossibile terminare la sessione.'
    });
  }
});

// Validazione dati
function dataValida(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [anno, mese, giorno] = value.split('-').map(Number);
  const data = new Date(Date.UTC(anno, mese - 1, giorno));

  return data.getUTCFullYear() === anno &&
    data.getUTCMonth() === mese - 1 &&
    data.getUTCDate() === giorno;
}

function orarioValido(value) {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) {
    return false;
  }

  const [ore, minuti] = value.split(':').map(Number);
  return ore <= 23 && minuti <= 59;
}

function idValido(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0;
}

// File del calendario React
app.use(express.static(path.join(__dirname, 'dist')));

// Stato pubblico minimale del server
app.get('/api/status', (req, res) => {
  res.json({ online: true });
});

// Tutte le API personali successive richiedono autenticazione.
app.use('/api/promemoria', requireAuth);
app.use('/api/chat', requireAuth);

// LETTURA PROMEMORIA
app.get('/api/promemoria', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        id,
        titolo,
        TO_CHAR(data, 'YYYY-MM-DD') AS data,
        orario,
        descrizione,
        completato
      FROM public.promemoria
      ORDER BY data ASC, orario ASC
    `);

    res.json(result.rows.map(item => ({
      ...item,
      id: Number(item.id)
    })));
  } catch (error) {
    console.error('ERRORE LETTURA:', error.message);

    res.status(500).json({
      error: 'Impossibile recuperare i promemoria.'
    });
  }
});

// CREAZIONE PROMEMORIA
app.post('/api/promemoria', async (req, res) => {
  try {
    const { id, titolo, data, orario, descrizione } = req.body;

    if (
      !idValido(id) ||
      typeof titolo !== 'string' ||
      !titolo.trim() ||
      !dataValida(data) ||
      !orarioValido(orario) ||
      (descrizione !== undefined && typeof descrizione !== 'string')
    ) {
      return res.status(400).json({
        error: 'Dati del promemoria non validi.'
      });
    }

    const result = await pool.query(`
      INSERT INTO public.promemoria
        (id, titolo, data, orario, descrizione, completato)
      VALUES ($1, $2, $3, $4, $5, FALSE)
      RETURNING id, titolo, TO_CHAR(data, 'YYYY-MM-DD') AS data,
                orario, descrizione, completato
    `, [
      id,
      titolo.trim(),
      data,
      orario,
      descrizione?.trim() || ''
    ]);

    res.status(201).json({
      ...result.rows[0],
      id: Number(result.rows[0].id)
    });
  } catch (error) {
    console.error('ERRORE CREAZIONE:', error.message);

    res.status(500).json({
      error: 'Impossibile creare il promemoria.'
    });
  }
});

// MODIFICA PROMEMORIA
app.put('/api/promemoria/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID non valido.' });
    }

    const { titolo, data, orario, descrizione, completato } = req.body;
    const modifiche = [];
    const valori = [];

    function aggiungi(campo, valore) {
      valori.push(valore);
      modifiche.push(`${campo} = $${valori.length}`);
    }

    if (Object.hasOwn(req.body, 'titolo')) {
      if (typeof titolo !== 'string' || !titolo.trim()) {
        return res.status(400).json({ error: 'Titolo non valido.' });
      }

      aggiungi('titolo', titolo.trim());
    }

    if (Object.hasOwn(req.body, 'data')) {
      if (!dataValida(data)) {
        return res.status(400).json({ error: 'Data non valida.' });
      }

      aggiungi('data', data);
    }

    if (Object.hasOwn(req.body, 'orario')) {
      if (!orarioValido(orario)) {
        return res.status(400).json({ error: 'Orario non valido.' });
      }

      aggiungi('orario', orario);
    }

    if (Object.hasOwn(req.body, 'descrizione')) {
      if (typeof descrizione !== 'string') {
        return res.status(400).json({ error: 'Descrizione non valida.' });
      }

      aggiungi('descrizione', descrizione.trim());
    }

    if (Object.hasOwn(req.body, 'completato')) {
      if (typeof completato !== 'boolean') {
        return res.status(400).json({ error: 'Stato non valido.' });
      }

      aggiungi('completato', completato);
    }

    if (modifiche.length === 0) {
      return res.status(400).json({
        error: 'Nessuna modifica ricevuta.'
      });
    }

    valori.push(id);

    const result = await pool.query(`
      UPDATE public.promemoria
      SET ${modifiche.join(', ')}
      WHERE id = $${valori.length}
      RETURNING id, titolo, TO_CHAR(data, 'YYYY-MM-DD') AS data,
                orario, descrizione, completato
    `, valori);

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: 'Promemoria non trovato.'
      });
    }

    res.json({
      ...result.rows[0],
      id: Number(result.rows[0].id)
    });
  } catch (error) {
    console.error('ERRORE MODIFICA:', error.message);

    res.status(500).json({
      error: 'Impossibile modificare il promemoria.'
    });
  }
});

// ELIMINAZIONE PROMEMORIA
app.delete('/api/promemoria/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID non valido.' });
    }

    const result = await pool.query(
      'DELETE FROM public.promemoria WHERE id = $1 RETURNING id',
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: 'Promemoria non trovato.'
      });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('ERRORE ELIMINAZIONE:', error.message);

    res.status(500).json({
      error: 'Impossibile eliminare il promemoria.'
    });
  }
});

// CHAT CON SMART AI
app.post('/api/chat', async (req, res) => {
  try {
    if (!ai) {
      return res.status(503).json({
        error: 'Chiave Gemini non configurata.'
      });
    }

    const { message, promemoria, oggi } = req.body;

    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        error: 'Messaggio non valido.'
      });
    }

    const elenco = Array.isArray(promemoria)
      ? promemoria.slice(0, 200)
      : [];

    const instructions = `
Sei Smart AI, l'assistente di un calendario personale.

La data di oggi è ${oggi || 'non specificata'}.

PROMEMORIA ATTUALI:
${JSON.stringify(elenco)}

Devi rispondere esclusivamente con JSON valido, senza markdown.

FORMATO:
{
  "reply": "Messaggio da mostrare all'utente",
  "action": null
}

Per creare un promemoria:
{
  "reply": "Ti propongo questo nuovo promemoria.",
  "action": {
    "type": "create",
    "data": {
      "titolo": "Titolo",
      "data": "YYYY-MM-DD",
      "orario": "HH:MM",
      "descrizione": ""
    }
  }
}

Per modificare un promemoria:
{
  "reply": "Ti propongo questa modifica.",
  "action": {
    "type": "update",
    "id": 123,
    "data": {
      "titolo": "Nuovo titolo"
    }
  }
}

Per eliminare:
{
  "reply": "Vuoi eliminare questo promemoria?",
  "action": {
    "type": "delete",
    "id": 123
  }
}

Per completare:
{
  "reply": "Vuoi segnare questo impegno come completato?",
  "action": {
    "type": "complete",
    "id": 123
  }
}

REGOLE:
- Usa soltanto gli ID realmente presenti nell'elenco.
- Non inventare promemoria o ID.
- Per modificare, includi soltanto i campi da cambiare.
- Se mancano informazioni necessarie, chiedi chiarimenti.
- Per eliminazioni e modifiche, identifica con certezza il promemoria.
- Per domande sugli impegni, usa l'elenco attuale.
- Non dichiarare mai che un'operazione è già stata eseguita.
- Una sola operazione per risposta.
- Se non serve modificare il calendario, usa action: null.
`;

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: `${instructions}\n\nMESSAGGIO UTENTE:\n${message.trim()}`,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.3,
        maxOutputTokens: 1500
      }
    });

    const risultato = JSON.parse(response.text);

    res.json({
      reply: String(risultato.reply || 'Non ho una risposta.'),
      action: risultato.action || null
    });
  } catch (error) {
    console.error('ERRORE GEMINI:', error);

    res.status(500).json({
      error: 'Errore durante la comunicazione con Gemini.'
    });
  }
});

// Gestione pagine React
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) {
    return next();
  }

  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// AVVIO SERVER
const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`Smart Calendar AI avviato sulla porta ${PORT}`);

  try {
    await pool.query('SELECT NOW()');
    console.log('PostgreSQL collegato correttamente!');
  } catch (error) {
    console.error('ERRORE POSTGRESQL:', error.message);
  }
});

// CHIUSURA ORDINATA DEL SERVER
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`Ricevuto ${signal}: chiusura del server...`);

  const timeout = setTimeout(() => {
    console.error('Timeout durante la chiusura del server.');
    process.exit(1);
  }, 10000);

  timeout.unref();

  server.close(async () => {
    try {
      await pool.end();
      console.log('Connessione PostgreSQL chiusa.');
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      console.error('Errore durante la chiusura:', error.message);
      clearTimeout(timeout);
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
