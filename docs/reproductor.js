// El reproductor oficial de YouTube para el modo reunión. Se carga solo al empezar una.
const Reproductor = {
  yt: null, abriendo: null,
  // avisos: { suena(video), termina(video), falla(video, codigo), bloqueado(), pausa(si) }
  abrir(avisos) {
    return this.abriendo ??= new Promise((bien, mal) => {
      const tarde = setTimeout(() => mal(new Error('El reproductor de YouTube no cargó. Revisa tu internet.')), 15000);
      const cual = () => this.yt.getVideoData?.()?.video_id || '';
      window.onYouTubeIframeAPIReady = () => {
        this.yt = new YT.Player('video', {
          width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => { clearTimeout(tarde); bien(); },
            onStateChange: ({ data }) => {
              if (data === YT.PlayerState.PLAYING) { avisos.pausa(false); avisos.suena(cual()); }
              else if (data === YT.PlayerState.PAUSED) avisos.pausa(true);
              else if (data === YT.PlayerState.ENDED) avisos.termina(cual());
            },
            onError: ({ data }) => avisos.falla(data),
            onAutoplayBlocked: () => avisos.bloqueado(),
          },
        });
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { clearTimeout(tarde); mal(new Error('El reproductor de YouTube no cargó. Revisa tu internet o tu bloqueador.')); };
      document.head.append(s);
    }).catch(e => { this.abriendo = null; throw e; });
  },
  poner(video) { this.yt.loadVideoById(video); },
  pausar(si) { if (si) this.yt.pauseVideo(); else this.yt.playVideo(); },
  parar() { this.yt?.stopVideo(); },
};
