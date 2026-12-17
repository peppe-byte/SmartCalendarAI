
import { useEffect, useState } from 'react';
import './App.css';

const mesi = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'
];

const giorni = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

function dataLocale(date) {
  const anno = date.getFullYear();
  const mese = String(date.getMonth() + 1).padStart(2, '0');
  const giorno = String(date.getDate()).padStart(2, '0');
  return `${anno}-${mese}-${giorno}`;
}

function dataValida(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;

  const [anno, mese, giorno] = value.split('-').map(Number);
  const data = new Date(anno, mese - 1, giorno);

  return (
    data.getFullYear() === anno &&
    data.getMonth() === mese - 1 &&
    data.getDate() === giorno
  );
}

function orarioValido(value) {
  if (!/^\d{2}:\d{2}$/.test(value || '')) return false;

  const [ore, minuti] = value.split(':').map(Number);

  return ore >= 0 && ore <= 23 && minuti >= 0 && minuti <= 59;
}

// Funzione comune per comunicare con il server
async function richiestaAPI(url, metodo = 'GET', dati = null) {
  const opzioni = { method: metodo };

  if (dati !== null) {
    opzioni.headers = {
      'Content-Type': 'application/json'
    };
    opzioni.body = JSON.stringify(dati);
  }

  const risposta = await fetch(url, opzioni);
  const risultato = await risposta.json().catch(() => ({}));

  if (!risposta.ok) {
    throw new Error(risultato.error || 'Operazione non riuscita.');
  }

  return risultato;
}

function App() {
  const oggi = new Date();

  // Autenticazione
  const [autenticato, setAutenticato] = useState(false);
  const [controlloAccesso, setControlloAccesso] = useState(true);
  const [passwordLogin, setPasswordLogin] = useState('');
  const [erroreLogin, setErroreLogin] = useState('');
  const [caricamentoLogin, setCaricamentoLogin] = useState(false);

  // Verifica della sessione
  useEffect(() => {
    async function verificaAccesso() {
      try {
        const risposta = await fetch('/api/auth/me');
        setAutenticato(risposta.ok);
      } catch {
        setAutenticato(false);
      } finally {
        setControlloAccesso(false);
      }
    }

    verificaAccesso();
  }, []);

  // Accesso con password
  async function eseguiLogin(e) {
    e.preventDefault();

    if (!passwordLogin || caricamentoLogin) return;

    setCaricamentoLogin(true);
    setErroreLogin('');

    try {
      const risultato = await richiestaAPI(
        '/api/auth/login',
        'POST',
        {
          password: passwordLogin,
          deviceName: 'Browser personale'
        }
      );

      setPasswordLogin('');
      setAutenticato(true);
    } catch (errore) {
      setErroreLogin(errore.message);
    } finally {
      setCaricamentoLogin(false);
    }
  }

  // Uscita dall'app
  async function eseguiLogout() {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST'
      });
    } catch (errore) {
      console.error('Errore durante la disconnessione:', errore);
    }

    setAutenticato(false);
    setPromemoria([]);
    setPromemoriaCaricati(false);
    setPagina('Calendario');
    setDettaglio(null);
  }

  const [pagina, setPagina] = useState('Calendario');
  const [mese, setMese] = useState(oggi.getMonth());
  const [anno, setAnno] = useState(oggi.getFullYear());
  const [dataSelezionata, setDataSelezionata] = useState(dataLocale(oggi));

  const [promemoria, setPromemoria] = useState([]);
  const [promemoriaCaricati, setPromemoriaCaricati] = useState(false);
  const [caricamentoPromemoria, setCaricamentoPromemoria] = useState(false);
  const [erroreSincronizzazione, setErroreSincronizzazione] = useState('');

  const [titolo, setTitolo] = useState('');
  const [orario, setOrario] = useState('09:00');
  const [descrizione, setDescrizione] = useState('');
  const [dataNuovo, setDataNuovo] = useState(dataLocale(oggi));
  const [dettaglio, setDettaglio] = useState(null);

  // Stati dell'assistente AI
  const [messaggi, setMessaggi] = useState([]);
  const [messaggioAI, setMessaggioAI] = useState('');
  const [caricamentoAI, setCaricamentoAI] = useState(false);
  const [azioneInAttesa, setAzioneInAttesa] = useState(null);
  const [operazioneInCorso, setOperazioneInCorso] = useState(false);

  // Carica i promemoria dal database quando l'utente accede
  async function caricaPromemoria() {
    setCaricamentoPromemoria(true);
    setErroreSincronizzazione('');

    try {
      const risultato = await richiestaAPI('/api/promemoria');

      if (!Array.isArray(risultato)) {
        throw new Error('Il server ha restituito dati non validi.');
      }

      setPromemoria(risultato);
      setPromemoriaCaricati(true);
    } catch (errore) {
      console.error('Errore caricamento promemoria:', errore);

      setErroreSincronizzazione(errore.message);
      setPromemoriaCaricati(false);
    } finally {
      setCaricamentoPromemoria(false);
    }
  }

  useEffect(() => {
    if (!autenticato) {
      setPromemoriaCaricati(false);
      return;
    }

    caricaPromemoria();
  }, [autenticato]);

  // Backup locale, aggiornato solo dopo il caricamento dal database
  useEffect(() => {
    if (!autenticato || !promemoriaCaricati) return;

    localStorage.setItem(
      'smartcalendar_promemoria',
      JSON.stringify(promemoria)
    );
  }, [promemoria, autenticato, promemoriaCaricati]);

  // Aggiorna il dettaglio aperto quando cambia un promemoria
  useEffect(() => {
    if (!dettaglio) return;

    const aggiornato = promemoria.find(
      p => String(p.id) === String(dettaglio.id)
    );

    setDettaglio(aggiornato || null);
  }, [promemoria]);

  const primoGiorno = new Date(anno, mese, 1);
  const numeroGiorni = new Date(anno, mese + 1, 0).getDate();
  const inizioSettimana = (primoGiorno.getDay() + 6) % 7;

  const celle = [
    ...Array(inizioSettimana).fill(null),
    ...Array.from({ length: numeroGiorni }, (_, i) => i + 1)
  ];

  function cambiaMese(direzione) {
    const nuovaData = new Date(anno, mese + direzione, 1);
    setMese(nuovaData.getMonth());
    setAnno(nuovaData.getFullYear());
  }

  function selezionaData(giorno) {
    const data = new Date(anno, mese, giorno);
    setDataSelezionata(dataLocale(data));
    setDataNuovo(dataLocale(data));
  }

  function vaiAData(value) {
    if (!value || !dataValida(value)) return;

    const data = new Date(`${value}T12:00:00`);
    setDataSelezionata(value);
    setDataNuovo(value);
    setMese(data.getMonth());
    setAnno(data.getFullYear());
  }

  // Crea un promemoria nel database
  async function aggiungiPromemoria(e) {
    e.preventDefault();

    if (operazioneInCorso) return;

    if (!titolo.trim() || !dataValida(dataNuovo) || !orarioValido(orario)) {
      return;
    }

    setOperazioneInCorso(true);
    setErroreSincronizzazione('');

    const nuovo = {
      id: Date.now(),
      titolo: titolo.trim(),
      data: dataNuovo,
      orario,
      descrizione: descrizione.trim()
    };

    try {
      const salvato = await richiestaAPI(
        '/api/promemoria',
        'POST',
        nuovo
      );

      setPromemoria(prev => [...prev, salvato]);
      setTitolo('');
      setDescrizione('');
      setDataSelezionata(salvato.data);
      setDettaglio(null);

      const data = new Date(`${salvato.data}T12:00:00`);
      setMese(data.getMonth());
      setAnno(data.getFullYear());
    } catch (errore) {
      console.error('Errore salvataggio:', errore);
      setErroreSincronizzazione(errore.message);
    } finally {
      setOperazioneInCorso(false);
    }
  }

  // Elimina un promemoria dal database
  async function eliminaPromemoria(id) {
    if (operazioneInCorso) return;

    setOperazioneInCorso(true);
    setErroreSincronizzazione('');

    try {
      await richiestaAPI(
        `/api/promemoria/${encodeURIComponent(id)}`,
        'DELETE'
      );

      setPromemoria(prev =>
        prev.filter(p => String(p.id) !== String(id))
      );

      setDettaglio(null);
    } catch (errore) {
      console.error('Errore eliminazione:', errore);
      setErroreSincronizzazione(errore.message);
    } finally {
      setOperazioneInCorso(false);
    }
  }

  // Modifica il completamento nel database
  async function cambiaCompletamento(id) {
    if (operazioneInCorso) return;

    const esistente = promemoria.find(
      p => String(p.id) === String(id)
    );

    if (!esistente) return;

    setOperazioneInCorso(true);
    setErroreSincronizzazione('');

    try {
      const aggiornato = await richiestaAPI(
        `/api/promemoria/${encodeURIComponent(id)}`,
        'PUT',
        { completato: !esistente.completato }
      );

      setPromemoria(prev => prev.map(p =>
        String(p.id) === String(id) ? aggiornato : p
      ));

      setDettaglio(null);
    } catch (errore) {
      console.error('Errore aggiornamento:', errore);
      setErroreSincronizzazione(errore.message);
    } finally {
      setOperazioneInCorso(false);
    }
  }

  // Invio del messaggio all'AI
  async function inviaMessaggio(e) {
    e.preventDefault();

    const testo = messaggioAI.trim();

    if (!testo || caricamentoAI || !promemoriaCaricati) return;

    setMessaggi(prev => [...prev, {
      ruolo: 'user',
      testo
    }]);

    setMessaggioAI('');
    setCaricamentoAI(true);
    setAzioneInAttesa(null);

    try {
      const risposta = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: testo,
          promemoria,
          oggi: dataLocale(new Date())
        })
      });

      const risultato = await risposta.json();

      if (!risposta.ok) {
        throw new Error(
          risultato.error || 'Errore nella comunicazione con l’AI.'
        );
      }

      setMessaggi(prev => [...prev, {
        ruolo: 'ai',
        testo: risultato.reply || 'Non ho una risposta.'
      }]);

      if (risultato.action) {
        setAzioneInAttesa(risultato.action);
      }
    } catch (errore) {
      console.error('ERRORE CHAT:', errore);

      setMessaggi(prev => [...prev, {
        ruolo: 'ai',
        testo: `Errore: ${errore.message}`
      }]);
    } finally {
      setCaricamentoAI(false);
    }
  }

  // Conferma ed esegue le operazioni proposte dall'AI
  async function confermaAzione() {
    if (!azioneInAttesa || operazioneInCorso) return;

    const { type, id, data } = azioneInAttesa;

    if (!['create', 'update', 'delete', 'complete'].includes(type)) {
      setAzioneInAttesa(null);
      return;
    }

    setOperazioneInCorso(true);
    setErroreSincronizzazione('');

    try {
      if (type === 'create') {
        if (
          !data ||
          typeof data.titolo !== 'string' ||
          !data.titolo.trim() ||
          !dataValida(data.data) ||
          !orarioValido(data.orario)
        ) {
          throw new Error('I dati del nuovo promemoria non sono validi.');
        }

        const nuovo = {
          id: Date.now(),
          titolo: data.titolo.trim(),
          data: data.data,
          orario: data.orario,
          descrizione: typeof data.descrizione === 'string'
            ? data.descrizione
            : ''
        };

        const salvato = await richiestaAPI(
          '/api/promemoria',
          'POST',
          nuovo
        );

        setPromemoria(prev => [...prev, salvato]);
        setDataSelezionata(salvato.data);
        setDataNuovo(salvato.data);

        const nuovaData = new Date(`${salvato.data}T12:00:00`);
        setMese(nuovaData.getMonth());
        setAnno(nuovaData.getFullYear());

        setMessaggi(prev => [...prev, {
          ruolo: 'ai',
          testo: `Promemoria "${salvato.titolo}" creato correttamente.`
        }]);
      }

      if (type === 'update') {
        const esistente = promemoria.find(
          p => String(p.id) === String(id)
        );

        if (!esistente || !data || typeof data !== 'object') {
          throw new Error('Non trovo il promemoria da modificare.');
        }

        const modifiche = {};

        if (Object.hasOwn(data, 'titolo')) {
          if (typeof data.titolo !== 'string' || !data.titolo.trim()) {
            throw new Error('Il titolo non è valido.');
          }
          modifiche.titolo = data.titolo.trim();
        }

        if (Object.hasOwn(data, 'data')) {
          if (!dataValida(data.data)) {
            throw new Error('La data non è valida.');
          }
          modifiche.data = data.data;
        }

        if (Object.hasOwn(data, 'orario')) {
          if (!orarioValido(data.orario)) {
            throw new Error("L'orario non è valido.");
          }
          modifiche.orario = data.orario;
        }

        if (Object.hasOwn(data, 'descrizione')) {
          if (typeof data.descrizione !== 'string') {
            throw new Error('La descrizione non è valida.');
          }
          modifiche.descrizione = data.descrizione;
        }

        if (Object.keys(modifiche).length === 0) {
          throw new Error('Non ci sono modifiche da applicare.');
        }

        const aggiornato = await richiestaAPI(
          `/api/promemoria/${encodeURIComponent(id)}`,
          'PUT',
          modifiche
        );

        setPromemoria(prev => prev.map(p =>
          String(p.id) === String(id) ? aggiornato : p
        ));

        setMessaggi(prev => [...prev, {
          ruolo: 'ai',
          testo: `Il promemoria "${aggiornato.titolo}" è stato modificato.`
        }]);
      }

      if (type === 'delete') {
        const esistente = promemoria.find(
          p => String(p.id) === String(id)
        );

        if (!esistente) {
          throw new Error('Non trovo il promemoria da eliminare.');
        }

        await richiestaAPI(
          `/api/promemoria/${encodeURIComponent(id)}`,
          'DELETE'
        );

        setPromemoria(prev => prev.filter(
          p => String(p.id) !== String(id)
        ));

        setMessaggi(prev => [...prev, {
          ruolo: 'ai',
          testo: `Il promemoria "${esistente.titolo}" è stato eliminato.`
        }]);
      }

      if (type === 'complete') {
        const esistente = promemoria.find(
          p => String(p.id) === String(id)
        );

        if (!esistente) {
          throw new Error('Non trovo il promemoria indicato.');
        }

        const aggiornato = await richiestaAPI(
          `/api/promemoria/${encodeURIComponent(id)}`,
          'PUT',
          { completato: true }
        );

        setPromemoria(prev => prev.map(p =>
          String(p.id) === String(id) ? aggiornato : p
        ));

        setMessaggi(prev => [...prev, {
          ruolo: 'ai',
          testo: `"${esistente.titolo}" è stato segnato come completato.`
        }]);
      }

      setAzioneInAttesa(null);
    } catch (errore) {
      console.error('Errore operazione AI:', errore);
      setErroreSincronizzazione(errore.message);

      setMessaggi(prev => [...prev, {
        ruolo: 'ai',
        testo: `Non sono riuscito a salvare l'operazione: ${errore.message}`
      }]);
    } finally {
      setOperazioneInCorso(false);
    }
  }

  function annullaAzione() {
    setAzioneInAttesa(null);

    setMessaggi(prev => [...prev, {
      ruolo: 'ai',
      testo: 'Operazione annullata. Non ho modificato i tuoi promemoria.'
    }]);
  }

  function descrizioneAzione(azione) {
    if (!azione) return '';

    if (azione.type === 'create') {
      return `Creare: ${azione.data?.titolo || 'Nuovo promemoria'} · ${azione.data?.data || ''} · ${azione.data?.orario || ''}`;
    }

    const esistente = promemoria.find(
      p => String(p.id) === String(azione.id)
    );

    if (!esistente) return 'Promemoria non trovato.';

    if (azione.type === 'delete') {
      return `Eliminare: ${esistente.titolo}`;
    }

    if (azione.type === 'complete') {
      return `Completare: ${esistente.titolo}`;
    }

    if (azione.type === 'update') {
      return `Modificare: ${esistente.titolo}`;
    }

    return 'Operazione non riconosciuta.';
  }

  const promemoriaGiorno = promemoria
    .filter(p => p.data === dataSelezionata)
    .sort((a, b) => a.orario.localeCompare(b.orario));

  const dataBella = new Date(`${dataSelezionata}T12:00:00`);

  if (controlloAccesso) {
    return (
      <main className="app">
        <section className="day-section">
          <h2>Smart Calendar AI</h2>
          <p>Verifica dell'accesso in corso...</p>
        </section>
      </main>
    );
  }

  if (!autenticato) {
    return (
      <main className="app">
        <section
          style={{
            minHeight: '100vh',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: '24px'
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '400px',
              padding: '32px',
              borderRadius: '20px',
              background: 'white',
              boxShadow: '0 10px 40px rgba(0,0,0,0.08)'
            }}
          >
            <div className="logo">
              ✦ Smart Calendar <span>AI</span>
            </div>

            <p className="eyebrow" style={{ marginTop: '30px' }}>
              AREA PERSONALE
            </p>

            <h1>Benvenuto</h1>

            <p>
              Inserisci la tua password per accedere al tuo calendario.
            </p>

            <form onSubmit={eseguiLogin}>
              <label htmlFor="password-login">Password</label>

              <input
                id="password-login"
                type="password"
                value={passwordLogin}
                onChange={e => setPasswordLogin(e.target.value)}
                placeholder="Inserisci la password"
                autoComplete="current-password"
                required
              />

              {erroreLogin && (
                <p style={{ color: '#dc2626' }}>
                  {erroreLogin}
                </p>
              )}

              <button
                className="primary-button"
                type="submit"
                disabled={caricamentoLogin || !passwordLogin}
                style={{ width: '100%', marginTop: '20px' }}
              >
                {caricamentoLogin ? 'Accesso in corso...' : 'Accedi'}
              </button>
            </form>

            <p style={{ marginTop: '24px', fontSize: '13px' }}>
              Accesso privato · Massimo due dispositivi autorizzati
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (!promemoriaCaricati) {
    return (
      <main className="app">
        <section className="day-section">
          <h2>Smart Calendar AI</h2>

          {caricamentoPromemoria ? (
            <p>Caricamento dei promemoria dal database...</p>
          ) : (
            <>
              <p style={{ color: '#dc2626' }}>
                Impossibile caricare i promemoria:
                {' '}{erroreSincronizzazione}
              </p>

              <button
                className="primary-button"
                onClick={caricaPromemoria}
                disabled={caricamentoPromemoria}
              >
                Riprova
              </button>

              <button
                className="delete-button"
                onClick={eseguiLogout}
              >
                Esci
              </button>
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="app">
      <aside className="sidebar">
        <div className="logo">✦ Smart Calendar <span>AI</span></div>

        <nav>
          {['Oggi', 'Calendario', 'Promemoria', 'Assistente AI'].map(tab => (
            <button
              key={tab}
              className={pagina === tab ? 'nav-item active' : 'nav-item'}
              onClick={() => setPagina(tab)}
            >
              {tab === 'Oggi' && '◷'}
              {tab === 'Calendario' && '▦'}
              {tab === 'Promemoria' && '♧'}
              {tab === 'Assistente AI' && '✧'}
              {' '}{tab}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <span>SMART CALENDAR AI</span>
          <small>La tua giornata, organizzata.</small>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div>
            <p className="eyebrow">IL TUO SPAZIO PERSONALE</p>
            <h1>{pagina}</h1>
          </div>

          <button
            className="delete-button"
            onClick={eseguiLogout}
            type="button"
          >
            Esci
          </button>
        </header>

        {erroreSincronizzazione && (
          <div
            style={{
              padding: '12px 16px',
              margin: '12px 0',
              borderRadius: '10px',
              background: '#fee2e2',
              color: '#991b1b'
            }}
          >
            Errore di sincronizzazione: {erroreSincronizzazione}
          </div>
        )}

        {pagina === 'Calendario' && (
          <>
            <section className="calendar-panel">
              <div className="calendar-heading">
                <div>
                  <p className="eyebrow">IL TUO CALENDARIO</p>
                  <h2>{mesi[mese]} {anno}</h2>
                </div>

                <div className="calendar-controls">
                  <button onClick={() => cambiaMese(-1)}>‹</button>
                  <button onClick={() => cambiaMese(1)}>›</button>
                  <button onClick={() => vaiAData(dataLocale(oggi))}>
                    Oggi
                  </button>
                </div>
              </div>

              <div className="date-jump">
                <label htmlFor="date-jump">Vai direttamente a una data:</label>
                <input
                  id="date-jump"
                  type="date"
                  value={dataSelezionata}
                  onChange={e => vaiAData(e.target.value)}
                />
              </div>

              <div className="calendar-grid">
                {giorni.map(g => (
                  <div className="weekday" key={g}>{g}</div>
                ))}

                {celle.map((giorno, indice) => {
                  if (!giorno) {
                    return <div className="empty-day" key={`empty-${indice}`} />;
                  }

                  const data = dataLocale(new Date(anno, mese, giorno));
                  const haPromemoria = promemoria.some(p => p.data === data);
                  const isOggi = data === dataLocale(oggi);
                  const isSelezionato = data === dataSelezionata;

                  return (
                    <button
                      key={giorno}
                      className={[
                        'calendar-day',
                        isOggi ? 'today' : '',
                        isSelezionato ? 'selected' : ''
                      ].join(' ')}
                      onClick={() => selezionaData(giorno)}
                    >
                      <span>{giorno}</span>
                      {haPromemoria && <i />}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="day-section">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">AGENDA GIORNALIERA</p>
                  <h2>
                    {dataBella.toLocaleDateString('it-IT', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric'
                    })}
                  </h2>
                </div>
              </div>

              <div className="day-reminders">
                {promemoriaGiorno.length === 0 ? (
                  <p className="empty-message">
                    Nessun promemoria per questo giorno.
                  </p>
                ) : (
                  promemoriaGiorno.map(p => (
                    <button
                      className="reminder-card"
                      key={p.id}
                      onClick={() => setDettaglio(p)}
                    >
                      <span className="reminder-time">{p.orario}</span>
                      <span className="reminder-title">
                        {p.titolo}
                        {p.completato && <small>Completato</small>}
                      </span>
                      <span className="task-arrow">›</span>
                    </button>
                  ))
                )}
              </div>
            </section>

            <section className="new-reminder">
              <p className="eyebrow">NUOVO IMPEGNO</p>
              <h2>Aggiungi un promemoria</h2>

              <form onSubmit={aggiungiPromemoria}>
                <label>Titolo</label>
                <input
                  value={titolo}
                  onChange={e => setTitolo(e.target.value)}
                  placeholder="Es. Studiare matematica"
                  required
                />

                <label>Data</label>
                <input
                  type="date"
                  value={dataNuovo}
                  onChange={e => setDataNuovo(e.target.value)}
                  required
                />

                <label>Orario</label>
                <input
                  type="time"
                  value={orario}
                  onChange={e => setOrario(e.target.value)}
                  required
                />

                <label>Descrizione</label>
                <textarea
                  value={descrizione}
                  onChange={e => setDescrizione(e.target.value)}
                  placeholder="Aggiungi tutti i dettagli..."
                  rows="3"
                />

                <button
                  className="primary-button"
                  type="submit"
                  disabled={operazioneInCorso}
                >
                  {operazioneInCorso ? 'Salvataggio...' : '+ Salva promemoria'}
                </button>
              </form>
            </section>
          </>
        )}

        {pagina === 'Oggi' && (
          <section className="day-section">
            <h2>Gli impegni di oggi</h2>

            <button
              className="primary-button"
              onClick={() => setPagina('Calendario')}
            >
              Apri calendario
            </button>

            {promemoria
              .filter(p => p.data === dataLocale(oggi))
              .sort((a, b) => a.orario.localeCompare(b.orario))
              .map(p => (
                <button
                  className="reminder-card"
                  key={p.id}
                  onClick={() => setDettaglio(p)}
                >
                  <span className="reminder-time">{p.orario}</span>
                  <span className="reminder-title">{p.titolo}</span>
                  <span className="task-arrow">›</span>
                </button>
              ))}
          </section>
        )}

        {pagina === 'Promemoria' && (
          <section className="day-section">
            <p className="eyebrow">TUTTI I TUOI IMPEGNI</p>
            <h2>Promemoria salvati</h2>

            {promemoria.length === 0 && (
              <p className="empty-message">
                Non hai ancora creato promemoria.
              </p>
            )}

            {[...promemoria]
              .sort((a, b) =>
                (a.data + a.orario).localeCompare(b.data + b.orario)
              )
              .map(p => (
                <button
                  className="reminder-card"
                  key={p.id}
                  onClick={() => setDettaglio(p)}
                >
                  <span className="reminder-time">{p.data} · {p.orario}</span>
                  <span className="reminder-title">
                    {p.titolo}
                    {p.completato && <small>Completato</small>}
                  </span>
                  <span className="task-arrow">›</span>
                </button>
              ))}

            <button
              className="primary-button"
              onClick={() => setPagina('Calendario')}
            >
              + Crea promemoria
            </button>
          </section>
        )}

        {pagina === 'Assistente AI' && (
          <section className="day-section">
            <p className="eyebrow">IL TUO ASSISTENTE PERSONALE</p>
            <h2>Smart AI ✦</h2>

            <p>
              Puoi chiedermi di organizzare i tuoi impegni, creare promemoria
              oppure controllare cosa hai in programma.
            </p>

            <div className="ai-chat">
              <div className="ai-messages">
                {messaggi.map((m, indice) => (
                  <div
                    key={indice}
                    className={
                      m.ruolo === 'user'
                        ? 'ai-message user'
                        : 'ai-message assistant'
                    }
                  >
                    <strong>{m.ruolo === 'user' ? 'Tu' : 'Smart AI'}</strong>
                    <p>{m.testo}</p>
                  </div>
                ))}

                {caricamentoAI && (
                  <div className="ai-message assistant">
                    <strong>Smart AI</strong>
                    <p>Sto pensando...</p>
                  </div>
                )}
              </div>

              {azioneInAttesa && (
                <div className="ai-action">
                  <h3>Conferma operazione</h3>
                  <p>{descrizioneAzione(azioneInAttesa)}</p>

                  {azioneInAttesa.type === 'update' && (
                    <pre>
                      {JSON.stringify(azioneInAttesa.data, null, 2)}
                    </pre>
                  )}

                  <p>Vuoi applicare questa modifica al calendario?</p>

                  <button
                    className="primary-button"
                    onClick={confermaAzione}
                    disabled={operazioneInCorso}
                  >
                    {operazioneInCorso ? 'Salvataggio...' : 'Conferma'}
                  </button>

                  <button
                    className="delete-button"
                    onClick={annullaAzione}
                    disabled={operazioneInCorso}
                  >
                    Annulla
                  </button>
                </div>
              )}

              <form className="ai-input-form" onSubmit={inviaMessaggio}>
                <input
                  value={messaggioAI}
                  onChange={e => setMessaggioAI(e.target.value)}
                  placeholder="Scrivi un messaggio a Smart AI..."
                  disabled={caricamentoAI}
                />

                <button
                  className="primary-button"
                  type="submit"
                  disabled={caricamentoAI || !messaggioAI.trim()}
                >
                  Invia
                </button>
              </form>
            </div>
          </section>
        )}

        <footer>
          SMART CALENDAR AI · DATI SINCRONIZZATI ONLINE
        </footer>
      </section>

      {dettaglio && (
        <div
          className="modal-overlay"
          onClick={() => setDettaglio(null)}
        >
          <div
            className="reminder-modal"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setDettaglio(null)}
            >
              ×
            </button>

            <p className="eyebrow">DETTAGLIO PROMEMORIA</p>
            <h2>{dettaglio.titolo}</h2>

            <p><strong>Data:</strong> {dettaglio.data}</p>
            <p><strong>Orario:</strong> {dettaglio.orario}</p>
            <p><strong>Descrizione:</strong></p>
            <p>{dettaglio.descrizione || 'Nessuna descrizione inserita.'}</p>

            <button
              className="primary-button"
              onClick={() => cambiaCompletamento(dettaglio.id)}
              disabled={operazioneInCorso}
            >
              {operazioneInCorso
                ? 'Attendi...'
                : dettaglio.completato
                  ? 'Segna come da fare'
                  : 'Segna come completato'}
            </button>

            <button
              className="delete-button"
              onClick={() => eliminaPromemoria(dettaglio.id)}
              disabled={operazioneInCorso}
            >
              Elimina promemoria
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
