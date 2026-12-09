// 체리톡 페이지에 "PC 프로그램 안에서 돌고 있다"는 표시와 몇 가지 기능만 열어줌
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cherryDesktop', {
  focus: () => ipcRenderer.send('focus-main')
});

// 테마 색이 바뀌면 창 조절 버튼 영역 색도 맞추기
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('desktop');
  const send = () => {
    const m = document.querySelector('meta[name=theme-color]');
    if (m) ipcRenderer.send('bar-color', m.getAttribute('content'));
  };
  send();
  new MutationObserver(send).observe(document.head, { subtree: true, attributes: true, attributeFilter: ['content'] });
});
