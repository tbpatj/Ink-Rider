// Ink Rider: draw a track together and ride it, live, with everyone else
// riding at the same time. See index.html for the room protocol.
//
// Modules have no side effects when imported; everything starts here, in
// this order. Timers that fire on the same tick run in the order they were
// set up, which decides the order of outgoing messages, so keep it.
import './styles/index.css';
import { initBlocks } from './game/blocks';
import { initClaims } from './game/claims';
import { initBoundsLoop } from './game/ride';
import { params } from './config';
import { loadSettings } from './settings';
import { initCanvasInput } from './input/canvasInput';
import { initKeyboard, initPageGuards } from './input/keyboard';
import { initTouchZones } from './input/touchZones';
import { initEmbed } from './net/embed';
import { initCursorLoop, initFlushLoop, initPoseLoop, initSendRateEase } from './net/sync';
import { initCamera } from './render/camera';
import { startLoop } from './loop';
import { initMenu } from './mode/menu';
import { initRace } from './mode/race';
import { initVersus } from './mode/versus';
import { initClearDialog } from './ui/clearDialog';
import { initCopyCode, initPlayersToggle } from './ui/hud';
import { initIcons } from './ui/icons';
import { initLobby } from './ui/lobby';
import { initMapDialog } from './ui/mapDialog';
import { initMenuUi } from './ui/menuUi';
import { initPicker } from './ui/picker';
import { initRaceUi } from './ui/raceUi';
import { initRideButtons } from './ui/rideUi';
import { initTapTips } from './ui/tapTip';
import { initToolbar } from './ui/toolbar';
import { initSelectPanel } from './ui/selectPanel';
import { initVersusUi } from './ui/versusUi';

loadSettings();
initIcons();
initClaims();
initBlocks();
initCopyCode();
initEmbed();
initBoundsLoop();
initPoseLoop();
initPlayersToggle();
initLobby();
initRideButtons();
initKeyboard();
initTouchZones();
initPageGuards();
initCamera();
initToolbar();
initSelectPanel();
initTapTips();
initFlushLoop();
initCanvasInput();
initCursorLoop();
initSendRateEase();
initMapDialog();
initClearDialog();
initMenu();
initMenuUi();
initPicker();
initVersus();
initVersusUi();
initRace();
initRaceUi();
startLoop();
// The runner's test ground (dev/playground): `pnpm dev`, then /?playground. Never in the build.
if (import.meta.env.DEV && params.has('playground')) void import('../dev/playground/main').then((m) => m.startPlayground());
