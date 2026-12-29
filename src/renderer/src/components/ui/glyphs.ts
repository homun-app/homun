// Le icone dei mockup approvati, con i nomi di Lucide: stessa griglia da 24, ma disegnate più piccole
// e con qualche forma propria (Settings, Cpu, Key…). Nascono da createLucideIcon, quindi sono icone
// Lucide a tutti gli effetti: stesso componente, stessa classe, stesso tratto. Dove una forma c'è qui,
// si importa da qui; per tutte le altre resta lucide-react.
import { createLucideIcon } from 'lucide-react'

/** Fatto */
export const Check = createLucideIcon('check', [['path', { d: 'm6 12.500 4 4 8-9', key: '0' }]])

/** Apri */
export const ChevronRight = createLucideIcon('chevron-right', [['path', { d: 'm9.500 6 6 6-6 6', key: '0' }]])

/** Indietro */
export const ChevronLeft = createLucideIcon('chevron-left', [['path', { d: 'm14.500 6-6 6 6 6', key: '0' }]])

/** Tendina */
export const ChevronDown = createLucideIcon('chevron-down', [['path', { d: 'm7 10 5 5 5-5', key: '0' }]])

/** Aggiungi */
export const Plus = createLucideIcon('plus', [['path', { d: 'M12 5v14M5 12h14', key: '0' }]])

/** Chiudi */
export const X = createLucideIcon('x', [['path', { d: 'm7 7 10 10M17 7 7 17', key: '0' }]])

/** Invia */
export const ArrowUp = createLucideIcon('arrow-up', [['path', { d: 'M12 19V5M6 11l6-6 6 6', key: '0' }]])

/** Cerca */
export const Search = createLucideIcon('search', [['circle', { cx: '11', cy: '11', r: '6.5', key: '0' }], ['path', { d: 'm16 16 4 4', key: '1' }]])

/** Altro */
export const Ellipsis = createLucideIcon('ellipsis', [['circle', { cx: '6', cy: '12', r: '1', key: '0' }], ['circle', { cx: '12', cy: '12', r: '1', key: '1' }], ['circle', { cx: '18', cy: '12', r: '1', key: '2' }]])

/** Da approvare */
export const ShieldCheck = createLucideIcon('shield-check', [['path', { d: 'M12 3.5 5 6v5.5c0 4.300 2.800 7.300 7 9 4.200-1.700 7-4.700 7-9V6z', key: '0' }], ['path', { d: 'm9 12 2.200 2.200L15.200 10', key: '1' }]])

/** Cartella */
export const Folder = createLucideIcon('folder', [['path', { d: 'M3.500 7.500a2 2 0 0 1 2-2H10l2 2.500h6.500a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z', key: '0' }]])

/** File */
export const File = createLucideIcon('file', [['path', { d: 'M7 3.500h7l4 4V20.500H7z', key: '0' }], ['path', { d: 'M14 3.500v4h4', key: '1' }]])

/** Elenco */
export const List = createLucideIcon('list', [['path', { d: 'M9 7h11M9 12h11M9 17h11M4.500 7h.01M4.500 12h.01M4.500 17h.01', key: '0' }]])

/** Pannello destro */
export const PanelRight = createLucideIcon('panel-right', [['rect', { x: '3.500', y: '5', width: '17', height: '14', rx: '2.500', key: '0' }], ['path', { d: 'M14.500 5v14', key: '1' }]])

/** Barra sinistra */
export const PanelLeft = createLucideIcon('panel-left', [['rect', { x: '3.500', y: '5', width: '17', height: '14', rx: '2.500', key: '0' }], ['path', { d: 'M9.500 5v14', key: '1' }]])

/** Computer */
export const Monitor = createLucideIcon('monitor', [['rect', { x: '3.500', y: '5', width: '17', height: '11.500', rx: '2', key: '0' }], ['path', { d: 'M9 20h6M12 16.500V20', key: '1' }]])

/** Modelli */
export const Cpu = createLucideIcon('cpu', [['rect', { x: '6.500', y: '6.500', width: '11', height: '11', rx: '2', key: '0' }], ['path', { d: 'M10 3.500v3M14 3.500v3M10 17.500v3M14 17.500v3M3.500 10h3M3.500 14h3M17.500 10h3M17.500 14h3', key: '1' }]])

/** Libreria */
export const Library = createLucideIcon('library', [['path', { d: 'M5 4v16M10 4v16M15 5l4 14.500', key: '0' }]])

/** Plugin */
export const Plug = createLucideIcon('plug', [['path', { d: 'M9 4v5M15 4v5M6 9h12v3a6 6 0 0 1-12 0zM12 18v3', key: '0' }]])

/** Attività */
export const Activity = createLucideIcon('activity', [['path', { d: 'M3 12h4l3-7 4 14 3-7h4', key: '0' }]])

/** Impostazioni */
export const Settings = createLucideIcon('settings', [['circle', { cx: '12', cy: '12', r: '3', key: '0' }], ['path', { d: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100', key: '1' }]])

/** Agenti */
export const Users = createLucideIcon('users', [['circle', { cx: '9', cy: '9', r: '3.500', key: '0' }], ['path', { d: 'M3 19c.5-3.500 3-5 6-5s5.500 1.500 6 5M16 6a3.200 3.200 0 0 1 0 6.200M18 14.500c1.800.700 2.800 2.200 3 4.500', key: '1' }]])

/** Routine */
export const RefreshCw = createLucideIcon('refresh-cw', [['path', { d: 'M5 11a7 7 0 0 1 12-4l2 2M19 13a7 7 0 0 1-12 4l-2-2M19 5v4h-4M5 19v-4h4', key: '0' }]])

/** Cassaforte */
export const Info = createLucideIcon('info', [['circle', { cx: '12', cy: '12', r: '8.5', key: '0' }], ['path', { d: 'M12 11v5M12 8h.01', key: '1' }]])
export const Key = createLucideIcon('key', [['circle', { cx: '8.500', cy: '15.500', r: '4', key: '0' }], ['path', { d: 'm11.500 12.500 8-8M16 8l3 3', key: '1' }]])

/** Uso e costi */
export const Gauge = createLucideIcon('gauge', [['path', { d: 'M4.500 17a8.500 8.500 0 1 1 15 0M12 14l4-5', key: '0' }]])

/** Stacca */
export const PictureInPicture2 = createLucideIcon('picture-in-picture-2', [['path', { d: 'M20.500 10V7a2 2 0 0 0-2-2h-13a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H10', key: '0' }], ['rect', { x: '13', y: '13', width: '8', height: '6', rx: '1.500', fill: 'currentColor', key: '1' }]])

/** Riporta qui */
export const CornerUpLeft = createLucideIcon('corner-up-left', [['path', { d: 'M9 6 4.500 10.500 9 15M4.500 10.500H15a4.500 4.500 0 0 1 4.500 4.500v3.500', key: '0' }]])

/** Ferma */
export const Square = createLucideIcon('square', [['rect', { x: '7', y: '7', width: '10', height: '10', rx: '2', fill: 'currentColor', key: '0' }]])

/** Prendi il controllo */
export const MousePointer2 = createLucideIcon('mouse-pointer-2', [['path', { d: 'm6 4 12.500 7.200-5.400 1.500-2.900 4.900z', key: '0' }]])

/** Avviso */
export const CircleAlert = createLucideIcon('circle-alert', [['circle', { cx: '12', cy: '12', r: '8', key: '0' }], ['path', { d: 'M12 8v5M12 16h.01', key: '1' }]])

/** Scarica */
export const ArrowDownToLine = createLucideIcon('arrow-down-to-line', [['path', { d: 'M12 4v11M8 11.500l4 4 4-4M5 19.500h14', key: '0' }]])

/** Voce */
export const Mic = createLucideIcon('mic', [['rect', { x: '9', y: '3.500', width: '6', height: '11', rx: '3', key: '0' }], ['path', { d: 'M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v2.500', key: '1' }]])

/** Ricordo */
export const Bookmark = createLucideIcon('bookmark', [['path', { d: 'M6 4.500h12V20l-6-4-6 4z', key: '0' }]])

/** Copia */
export const Copy = createLucideIcon('copy', [['rect', { x: '8.500', y: '8.500', width: '11', height: '11', rx: '2', key: '0' }], ['path', { d: 'M15.500 8.500v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2', key: '1' }]])

/** Ingrandisci */
export const Maximize2 = createLucideIcon('maximize-2', [['path', { d: 'M14 4.500h5.500V10M19.500 4.500 13 11M10 19.500H4.500V14M4.500 19.500 11 13', key: '0' }]])

/** Riduci */
export const Minimize2 = createLucideIcon('minimize-2', [['path', { d: 'M19.500 10H14V4.500M14 10l6-6M4.500 14H10v5.500M10 14l-6 6', key: '0' }]])

/** Lavori */
export const ListChecks = createLucideIcon('list-checks', [['rect', { x: '4', y: '4.500', width: '16', height: '15', rx: '2.500', key: '0' }], ['path', { d: 'M8 9.500h.01M8 14.500h.01M11.500 9.500H16M11.500 14.500H16', key: '1' }]])

/** File nascosti */
export const Eye = createLucideIcon('eye', [['path', { d: 'M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z', key: '0' }], ['circle', { cx: '12', cy: '12', r: '2.500', key: '1' }]])

/** Carica */
export const ArrowUpFromLine = createLucideIcon('arrow-up-from-line', [['path', { d: 'M12 16V5M7.500 9.500 12 5l4.500 4.500M5 19h14', key: '0' }]])

/** Scarica */
export const Download = createLucideIcon('download', [['path', { d: 'M12 5v11M7.500 11.500 12 16l4.500-4.500M5 19h14', key: '0' }]])

/** Collegamento */
export const Link2 = createLucideIcon('link-2', [['path', { d: 'M10 7H8a5 5 0 0 0 0 10h2M14 7h2a5 5 0 0 1 0 10h-2M8.500 12h7', key: '0' }]])

/** Attenzione */
export const TriangleAlert = createLucideIcon('triangle-alert', [['path', { d: 'M12 4 3 19.500h18zM12 10v4.500M12 17h.01', key: '0' }]])

/** Mappa */
export const Network = createLucideIcon('network', [['rect', { x: '9', y: '3.500', width: '6', height: '5', rx: '1.500', key: '0' }], ['rect', { x: '3', y: '15.500', width: '6', height: '5', rx: '1.500', key: '1' }], ['rect', { x: '15', y: '15.500', width: '6', height: '5', rx: '1.500', key: '2' }], ['path', { d: 'M12 8.500V12M6 15.500V12h12v3.500', key: '3' }]])

/** Filtra */
export const ListFilter = createLucideIcon('list-filter', [['path', { d: 'M5 7.500h14M8 12h8M10.500 16.500h3', key: '0' }]])

/** Griglia */
export const LayoutGrid = createLucideIcon('layout-grid', [['rect', { x: '4.500', y: '4.500', width: '6', height: '6', rx: '1.500', key: '0' }], ['rect', { x: '13.500', y: '4.500', width: '6', height: '6', rx: '1.500', key: '1' }], ['rect', { x: '4.500', y: '13.500', width: '6', height: '6', rx: '1.500', key: '2' }], ['rect', { x: '13.500', y: '13.500', width: '6', height: '6', rx: '1.500', key: '3' }]])

/** Calendario */
export const Calendar = createLucideIcon('calendar', [['rect', { x: '4', y: '5.500', width: '16', height: '14.500', rx: '2', key: '0' }], ['path', { d: 'M4 10h16M8.500 3.500v4M15.500 3.500v4', key: '1' }]])
