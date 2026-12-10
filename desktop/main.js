// 체리톡 PC: 체리톡 사이트를 크롬 버튼 없는 창으로 띄우고, 트레이에 상주
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, nativeImage, session } = require('electron');
const path = require('path');

const URL_BASE = 'https://dengdeng-ai.github.io/cherrytalk/';
const BAR_H = 32;
let win = null, tray = null, quitting = false;
const OPEN = new Map();      // 창 이름 → 열린 창 (채팅방, 통화)

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('com.dengdeng.cherrytalk');

// 제목 줄 자리(창 조절 버튼 옆)까지 앱이 쓰게 하고, 끌어서 창 옮기는 부분만 표시
const BAR_CSS = `
  body{padding-top:${BAR_H}px!important;background:var(--bar)}
  .tbar{display:flex!important;align-items:center;gap:7px;position:fixed;left:0;top:0;right:140px;height:${BAR_H}px;padding-left:10px;font-size:12px;color:var(--ink);background:var(--bar);-webkit-app-region:drag;z-index:50}
  .tbar img{width:16px;height:16px;border-radius:4px}
  html.pc .app{height:calc((100dvh - ${BAR_H}px) / .8)!important}
`;

function contrast(c) {
  const m = String(c).match(/\d+(\.\d+)?/g); if (!m) return '#333333';
  const [r, g, b] = m.map(Number); return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#3a2a22' : '#ffffff';
}

function opts(extra) {
  return Object.assign({
    backgroundColor: '#fff8e6',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#fff8e6', symbolColor: '#3a2a22', height: BAR_H },
    autoHideMenuBar: true,
    webPreferences: { spellcheck: false, preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, spellcheck: false }
  }, extra || {});
}

function wire(w) {
  // Ctrl+R, F5: 캐시 무시하고 새로 받기 (고친 게 바로 보이게)
  w.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && (i.key === 'F5' || ((i.control || i.meta) && i.key.toLowerCase() === 'r'))) { e.preventDefault(); w.webContents.reloadIgnoringCache(); }
  });
  w.webContents.on('did-finish-load', () => { w.webContents.insertCSS(BAR_CSS).catch(() => {}); });
  // 체리톡 안의 새 창(채팅방, 통화)은 같은 모양 창으로, 바깥 링크는 브라우저로
  w.webContents.setWindowOpenHandler(({ url, features, frameName }) => {
    if (url.startsWith(URL_BASE)) {
      const old = frameName && OPEN.get(frameName);
      if (old && !old.isDestroyed()) {          // 이미 열린 방이면 새로 안 열고 앞으로
        if (old.isMinimized()) old.restore();
        old.show(); old.setAlwaysOnTop(true); old.moveTop(); old.focus(); setTimeout(() => { if (!old.isDestroyed()) old.setAlwaysOnTop(false); }, 150);   // 윈도우가 앞으로 못 오게 막을 때가 있어서
        if (/[?&](ring|call)=/.test(url)) old.loadURL(url);
        return { action: 'deny' };
      }
      const f = (k) => { const m = new RegExp('(?:^|,)\\s*' + k + '=(-?\\d+)').exec(features || ''); return m ? +m[1] : null; };
      const o = { width: f('width') || 430, height: f('height') || 760, minWidth: 320, minHeight: 420, useContentSize: true };
      if (f('left') !== null && f('top') !== null) { o.x = f('left'); o.y = f('top'); }
      return { action: 'allow', overrideBrowserWindowOptions: opts(o) };
    }
    shell.openExternal(url); return { action: 'deny' };
  });
  w.webContents.on('did-create-window', (child, d) => {
    wire(child);
    if (d && d.frameName) { OPEN.set(d.frameName, child); child.on('closed', () => OPEN.delete(d.frameName)); }
  });
  w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(URL_BASE)) { e.preventDefault(); shell.openExternal(url); } });
}

// 메인 창 위치·크기 기억
const fs = require('fs');
const BOUNDS = () => path.join(app.getPath('userData'), 'bounds.json');
function loadBounds() { try { return JSON.parse(fs.readFileSync(BOUNDS(), 'utf8')); } catch (e) { return null; } }
function saveBounds() { try { if (win && !win.isMinimized() && !win.isMaximized()) fs.writeFileSync(BOUNDS(), JSON.stringify(win.getBounds())); } catch (e) {} }

function createMain() {
  const b = loadBounds() || {};
  win = new BrowserWindow(opts(Object.assign({ width: 420, height: 760, minWidth: 320, minHeight: 480, show: false }, b.width ? { x: b.x, y: b.y, width: b.width, height: b.height } : {})));
  let t = null; const later = () => { clearTimeout(t); t = setTimeout(saveBounds, 500); };
  win.on('move', later); win.on('resize', later);
  wire(win);
  win.loadURL(URL_BASE);
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // 닫기 누르면 꺼지지 않고 트레이로
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
}

function show() {        // 창이 이미 없어졌으면(닫혔다 다시 켤 때) 새로 만들어서 띄움
  if (!app.isReady()) return;
  if (!win || win.isDestroyed()) { quitting = false; createMain(); win.once('ready-to-show', () => { if (win && !win.isDestroyed()) win.show(); }); return; }
  try { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } catch (e) {}
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('체리톡');
  const menu = () => Menu.buildFromTemplate([
    { label: '열기', click: show },
    { type: 'separator' },
    { label: '컴퓨터 켤 때 실행', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: (it) => { app.setLoginItemSettings({ openAtLogin: it.checked, args: ['--hidden'] }); } },
    { type: 'separator' },
    { label: '종료', click: () => { quitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu());
  tray.on('click', show);
  tray.on('right-click', () => tray.setContextMenu(menu()));
}

// 페이지가 알려주는 테마 색에 맞춰 창 조절 버튼 영역 색 바꾸기
ipcMain.on('bar-color', (e, c) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w || !c) return;
  const m = String(c).match(/\d+(\.\d+)?/g), hex = /^#[0-9a-f]{6}$/i.test(c) ? c : (m && m.length >= 3 ? '#' + m.slice(0, 3).map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('') : null);
  if (!hex) return;
  try { w.setTitleBarOverlay({ color: hex, symbolColor: contrast(hex.match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16)).join(',')), height: BAR_H }); } catch (err) {}
});
// 알림 눌렀을 때 창 앞으로
ipcMain.on('focus-main', () => show());
process.on('uncaughtException', (e) => { console.error(e); });      // 오류 창 대신 기록만

app.on('second-instance', show);
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(() => {
  // 처음 설치하면 컴퓨터 켤 때 자동 실행 켜두기 (트레이 메뉴에서 끌 수 있음)
  if (!app.getLoginItemSettings().wasOpenedAtLogin && !require('fs').existsSync(path.join(app.getPath('userData'), '.first'))) {
    try { require('fs').writeFileSync(path.join(app.getPath('userData'), '.first'), '1'); app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); } catch (e) {}
  }
  session.defaultSession.clearCache().catch(() => {});   // 켤 때마다 최신 화면으로
  createMain();
  buildTray();
});
app.on('window-all-closed', (e) => { /* 트레이에 남아 있음 */ });
