// Escucha los avisos de "algo cambió" para refrescar en el momento, sin preguntar a cada rato.
// Habla el protocolo de Supabase Realtime (https://supabase.com/docs/guides/realtime/protocol). Si se cae, la página sigue preguntando de vez en cuando.
const Vivo = {
  ws: null, temas: new Set(), unidos: new Set(), espera: 1000, n: 0, latido: 0, aviso: 0, alCambiar: null,
  get activo() { return this.temas.size > 0 && this.unidos.size >= this.temas.size; },
  escuchar(codigos, alCambiar) {
    this.alCambiar = alCambiar;
    const nuevos = new Set(codigos.map(c => 'realtime:dj-' + c));
    for (const t of this.temas) if (!nuevos.has(t)) { this.unidos.delete(t); this.mandar(t, 'phx_leave', {}); }
    const faltan = [...nuevos].filter(t => !this.temas.has(t));
    this.temas = nuevos;
    if (!nuevos.size) { this.ws?.close(); this.ws = null; } else if (!this.ws) this.abrir(); else faltan.forEach(t => this.unirse(t));
  },
  mandar(topic, event, payload) { if (this.ws?.readyState === 1) { const ref = String(++this.n); this.ws.send(JSON.stringify({ topic, event, payload, ref, join_ref: ref })); } },
  unirse(t) { this.mandar(t, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } }); },
  // Varios avisos seguidos valen por uno.
  cambio() { clearTimeout(this.aviso); this.aviso = setTimeout(() => this.alCambiar?.(), 60); },
  abrir() {
    let ws;
    try { ws = this.ws = new WebSocket(`${new URL(SERVIDOR).origin.replace('http', 'ws')}/realtime/v1/websocket?apikey=${LLAVE_PUBLICA}&vsn=1.0.0`); } catch { this.ws = null; return; }
    ws.onopen = () => { this.temas.forEach(t => this.unirse(t)); clearInterval(this.latido); this.latido = setInterval(() => this.mandar('phoenix', 'heartbeat', {}), 20000); };
    ws.onmessage = ({ data }) => {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (!this.temas.has(m.topic)) return;
      if (m.event === 'broadcast') this.cambio();
      else if (m.event === 'phx_reply' && m.payload?.status === 'ok' && !this.unidos.has(m.topic)) { this.unidos.add(m.topic); this.espera = 1000; this.cambio(); } // por si algo cambió mientras conectaba
      else if (m.event === 'phx_error' || m.event === 'phx_close') ws.close();
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null; this.unidos.clear(); clearInterval(this.latido);
      setTimeout(() => { if (!this.ws && this.temas.size) this.abrir(); }, this.espera); this.espera = Math.min(this.espera * 2, 30000);
    };
  },
};
