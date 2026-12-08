/* Icone dell'interfaccia (R03 di app-forge): simboli standard disegnati a tratto tondo da 2,
   nello stile della nota della musica e di Takotta. Sono SVG in linea (nessun font da scaricare)
   e prendono il colore del testo; scelte nella pagina di proposte del 2026-12-08 (variante «Tratto tondo»).
   Sempre nascoste ai lettori di schermo: il pulsante porta il suo aria-label o un testo visibile. */

const ICONS = {
  settings:
    '<path d="M21.49,11.53 L21.40,13.39 L18.78,14.43 L18.18,15.70 L19.04,18.38 L17.66,19.63 L15.08,18.51 L13.75,18.98 L12.47,21.49 L10.61,21.40 L9.57,18.78 L8.30,18.18 L5.62,19.04 L4.37,17.66 L5.49,15.08 L5.02,13.75 L2.51,12.47 L2.60,10.61 L5.22,9.57 L5.82,8.30 L4.96,5.62 L6.34,4.37 L8.92,5.49 L10.25,5.02 L11.53,2.51 L13.39,2.60 L14.43,5.22 L15.70,5.82 L18.38,4.96 L19.63,6.34 L18.51,8.92 L18.98,10.25Z"/><circle cx="12" cy="12" r="3"/>',
  close: '<path d="M6 6 18 18M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7"/><path d="M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7Z"/><path d="M10 11v6M14 11v6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3.5 9h17M3.5 15h17"/>',
  warning: '<path d="M10.3 4.2a2 2 0 0 1 3.4 0l7.6 13.2A2 2 0 0 1 19.6 20.4H4.4a2 2 0 0 1-1.7-3Z"/><path d="M12 9.5v4.5M12 17.2v.1"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  coffee: '<path d="M4 9h12v5a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6Z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5c-1 1 1 2 0 3M12 3.5c-1 1 1 2 0 3"/>',
  play: '<path d="M8 5.5v13l10.5-6.5Z"/>',
  pause: '<path d="M9 5.5v13M15 5.5v13"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  undo: '<path d="M8.5 4.5 4 9l4.5 4.5"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>',
  up: '<path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/>',
  down: '<path d="M12 5v14M6.5 13.5 12 19l5.5-5.5"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18.5Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  ruler: '<path d="M3.5 15.5 15.5 3.5l5 5-12 12Z"/><path d="M7 12l2 2M10 9l1.5 1.5M13 6l2 2"/>',
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`ic ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
