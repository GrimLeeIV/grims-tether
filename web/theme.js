// Applies the saved look before the page paints (same presets as Grim's IMG GEN / Sloppa Studio).
(function () {
  window.TETHER_THEME = {
    accents: {
      Violet: '#8B5CF6', Indigo: '#6366F1', Blue: '#3B82F6', Cyan: '#06B6D4', Teal: '#14B8A6',
      Toxic: '#84CC16', Amber: '#F59E0B', Orange: '#F97316', Crimson: '#E11D48', Rose: '#F43F5E',
      Pink: '#EC4899', Fuchsia: '#D946EF', Bone: '#D6D3D1',
    },
    surfaces: {
      Midnight: ['#0A0B10', '#12141C', '#191C27', '#252a3a'],
      Dusk: ['#0D0A12', '#16121E', '#1F1929', '#30283E'],
      Charcoal: ['#0F0F11', '#18181B', '#202024', '#2E2E33'],
      Abyss: ['#050506', '#0C0C0F', '#131317', '#1F1F25'],
    },
    typefaces: {
      Studio: ["'Segoe UI Variable Display', 'Segoe UI', Roboto, system-ui, sans-serif", "'Segoe UI Variable Text', 'Segoe UI', Roboto, system-ui, sans-serif"],
      Terminal: ["ui-monospace, 'Cascadia Mono', 'Fira Code', monospace", "ui-monospace, 'Cascadia Mono', 'Fira Code', monospace"],
      Rounded: ["ui-rounded, 'Nunito', 'Segoe UI', system-ui, sans-serif", "ui-rounded, 'Nunito', 'Segoe UI', system-ui, sans-serif"],
    },
    apply(st) {
      const T = window.TETHER_THEME, r = document.documentElement.style;
      const accent = st.accent || T.accents.Violet;
      r.setProperty('--accent', accent);
      if (!(window.CSS && CSS.supports && CSS.supports('color', 'color-mix(in srgb, red, blue)'))) {
        // TV browsers and older phones can't mix colours in CSS.
        const c = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
        r.setProperty('--accent-2', `rgb(${c.map((v) => Math.round(v * 0.55 + 255 * 0.45)).join(',')})`);
        r.setProperty('--accent-soft', `rgba(${c.join(',')},.18)`);
        r.setProperty('--accent-line', `rgba(${c.join(',')},.45)`);
      }
      const s = T.surfaces[st.surface] || T.surfaces.Midnight;
      ['page', 'card', 'raised', 'border'].forEach((k, i) => r.setProperty('--' + k, s[i]));
      const t = T.typefaces[st.typeface] || T.typefaces.Studio;
      r.setProperty('--font-title', t[0]);
      r.setProperty('--font-body', t[1]);
      const meta = document.querySelector('meta[name=theme-color]');
      if (meta) meta.content = s[0];
    },
  };
  try {
    const st = JSON.parse(localStorage.getItem('tether-settings') || 'null');
    window.TETHER_THEME.apply(st || {});
  } catch (e) { /* first run */ }
})();
