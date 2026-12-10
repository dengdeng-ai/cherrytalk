/* 미니미 도트 (원래 스킨에서 옮김) */
(function () {
const PAL = { K:'#2a2a2a', Y:'#ffe27a', y:'#5a4630', S:'#ffe0c8', P:'#ff4fa3', p:'#ffb3d6', W:'#ffffff',
  G:'#9a9a9a', g:'#d0d0d0', B:'#9b7a5e', b:'#6e5440', D:'#3a3a3a', L:'#f4f4f4', R:'#e8173a',
  n:'#a87a4a', C:'#7cc8ff', O:'#ffb347' };
const CHARS = {"miso": {"rows": [".............AAAAB....................", "...........AB.....A...................", "..........A........B..................", ".........A.....BBBBB.BBB..............", ".............BBCCAAABCCCBB............", "..B....B...BBCCCACAAAAACCCBB...B....B.", "...B.BBDB.BCCCDDDDDADDADDCCCB.BDBB.B..", "....BDDDDBCCDDEEEDDDDDEADDCCCBDDDCB...", "...BDDDDCBCDDEEEECEEEEEEEDDCCBDDDDDB..", "..BDDDDDCCCDDEEEECEEEEEEEEDDCCCDDDDDB.", ".BCDDDDCBCDDEECDDECEEDDCDEDDCCBDDDDDCB", ".BCDDDCB.CDDEDCDDDCDDDDDCDEDDC.BDDDDCB", ".BCDDDCB.CDDDCFCDDDCDDDDDCDDDC.BCCDCCB", "BCCCDCB.BDDDDCFCDDDDCDDDDCDDDCB.BCCCCB", ".BCCCCB.BDDDCFGFCDDDDCDDDDCDDCB.BCCCCB", ".BCCCB..BDDHCHHHFFCDDDCCHHCHCCB..BCCB.", "..BCCB.BDDDCHHHHGGFFFCCHHHHCCCCB.BCB.B", "...BCB.BDDCCFIHHGGGGFFFIHHCCCCCB.BCB..", "....B..BDJGCFHHHGGGGGGGHHHFCGCCB..B...", "...B...BDJGCKKGGGLLLLLGGGKKCGCCB...B..", ".......BDCJJKKKGGLMMMLGGKKKJJCCB......", ".......BCCDDJKGGGLMMMLGGGKJDDCCB......", "........BCDDJGGGGGLLLGGGFFJDDCCB......", "........BCCDCJGGGGGGGGGFFJCDCCB.......", ".........BCDCCJJFFFFFFFJJCCDCCB.......", ".........BCCDBBNBOBOBOBNBBDCC.........", ".........BCCBNNPFFFFFFFPNNBCCB........", "......B.BCCBNNQNPNPNPNPNQNNBCCB.......", ".......BCCCBNBQQNNNONQNQQBNBBCCBB.....", ".........CBBBBQQNNOOOQNQQBBBCB........", "........BB.JGNQQNNNONQNQQNFJ.CB.......", "...........JGNQQNNNONQNQQNFJ..........", "...........JGBBBBBBBBBBBBBFJ..........", "...........JGFJGGGGOGGFFJFFJ..........", "...........JGFJGGGGGGGGFJFFJ..........", "...........JGFBONOONOONRBFFJ..........", "...........NOBNNNNNNNNNNNBRN..........", "..........JGGBQQQQQQQQQQQBFFJ.........", "..........JGFNNNNNNNNNNNNNFFJ.........", "..........JGBNNNNNNNNNNNNNBFJ.........", "...........JBQQQQQQQQQQQQQBJ..........", "............BBNBNBNBNBNBNBB...........", "..............BSTSB.BTSSB.............", "..............BTSSB.BSSTB.............", ".............BSSSTB.BSTSB.............", ".............BUUUB...BUUUB............", ".............BQQQB...BQQQB............", ".............BUUUB...BUUUB............", ".............BQQQB...BQQQB............", ".............BUUUUB.BUUUUB............", ".............BQUUUUBUUUQUB............", ".............BUUUUUBUUUUUB............", "..............BBBBB.BBBBB............."], "pal": {"A": "#3a2c26", "B": "#2e1e1a", "C": "#bea17d", "D": "#e7d0b3", "E": "#ffefd9", "F": "#ecb8a5", "G": "#ffeadf", "H": "#140c0c", "I": "#ffffff", "J": "#895138", "K": "#ff8a98", "L": "#925546", "M": "#ff9486", "N": "#3c3c3a", "O": "#d8d8de", "P": "#af9583", "Q": "#5c5c58", "R": "#bfbfbf", "S": "#3a3230", "T": "#6a5a52", "U": "#151316"}}, "seomir": {"rows": ["...........AAAA.AAA..........", ".........AABBBAABBBAA........", ".......AABBCCCBBCBBBBA.......", "....A.ABBCCCCCCCCCCCBBA......", ".....ABBDDCCCCCCCCDDCBBA.....", "....ABCDDDDDBDDDDDDDDCBBA....", "...ABCDDCCCBDDDDDDCCCDCBBA...", "...ABCDCCCBCCDBDCCCCCDCBBA...", "..ABCCCCCCBCCCBCCCCCCCCCBBA..", ".ABBCCCBCBBCCCBCCBCCCCCCBBA..", ".ABCCCBCCBBCCCCBCBCCCBCCBBA..", "A.BCCCBCCBEBCCCCBCBCCCBCBBBA.", "..ABCBBCBEEBCCBCCEBBCCBBBBA.A", "..ABCBBFFFFEBCCBCFFFFCCBBBA..", "...ABBFGHFFGEBCCFGHFFBCBBA...", "...AIJBGKHHGGEBBGGKHHEBBBA...", "..A.IJBGGGGGGGGGGGGGGEBEA.A..", "....ALIJJJJJJJJJMJJJJEIIA....", ".....ALIJJJJJMMMJJJJEILA.....", "......LIJJJJJJJJJJJEEIL......", "......A.IJJJJJJJJEEEI.A......", ".........LIIEEEEEEIL.........", "........ANOOOOPOOOONA........", ".......ANPOQQQPQQQOPNA.......", "......AQNPQQQQOQQQOPNOA......", "......ANQPQQQQOQQQOPONA......", "......ANQPQQQQOQQQOAONA......", "......ANQAQQQQOQQQOAONA......", "......ANQAQQQQOQQQOAONA......", "......ANQAQQQQOQQQOAONA......", "......ANQAQQQQOQQQOAONA......", "......ANQAQQQQOQQQOAONA......", "......ANQAOOOOOOOOOAONA......", "......ANQAAAARRRRAAAONA......", ".....IJJEASSSSSSSSRAEEEI.....", ".....IJJEASSSSSSSSRAEEEI.....", ".....IJJIASSSSASSSRAIEEI.....", "......II.ASSSA.ASSRA.II......", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASSRA.........", ".........ASSRA.ASRRA.........", ".........ARSRA.ARRRA.........", ".........ARRRA.ARAAA.........", "........AOAARA.AAQOOA........", ".......AQQQQAA.AQQQOOA.......", ".......AOOOOOA.AOOOOOA.......", "........AAAAA...AAAAA........"], "pal": {"A": "#2a1c16", "B": "#88756a", "C": "#b8a092", "D": "#dbc4b6", "E": "#e0a38b", "F": "#140c0c", "G": "#ffd1ba", "H": "#5a4c44", "I": "#894e38", "J": "#ffe8db", "K": "#ffffff", "L": "#564439", "M": "#925546", "N": "#2a2a30", "O": "#c4c6d0", "P": "#9a9aa6", "Q": "#f4f4f6", "R": "#3a3d4a", "S": "#4c5060"}}, "girl": {"rows": ["......................................", ".................zzzzzzz..............", ".....zzz.......zzCCCCCCCzz.......zzz..", "....zCCCz....zzCCCCCCCCCCCzz....zCCCz.", "...zCccCCz..zCCCCCCCCCCCCCCCz..zCccCCz", "...zCCCCCz.zCCCcccccccccccCCCz.zCCCCCz", "...zCCCCCzzCCCcccccccccccccCCCzzCCCCCz", "...zCCCCCzzCCccccCCCCCCCccccCCzzCCCCCz", "...zCCCCCzCCCccCCCCCCCCCCCccCCCzCCCCCz", "....zCCCzzCCCCCCCCCCCCCCCCCCCCCzzCCCz.", ".....zzz.zCCCCCzCCCzCCCzCCzCCCCz.zzz..", ".........zCCCCCzCCCzCCCzCCzCCCCz......", ".........zCZCZCzCZCzCZCzCZzZCZCz......", ".........zCCCCCzzCCzCzCzCzzCCCCz......", ".........zCCCzCzSzCzzSzCzSzzCCCz......", ".........zCCCSzESSzSSSSzSEESCCCz......", ".........zCCCSwESSSSSSSSSEwSCCCz......", ".........zCCCSEESSSSSSSSSEESCCCz......", ".........zCCCkkkSSoooooSSkkkCCCz......", ".........zCCCkkkSSommmoSSkkkCCCz......", ".........zCCCzSSSSommmoSSSSzCCCz......", ".........zCCCzoSSSoooooSSSozCCCz......", ".........zCCCz.oSSSSSSSSSo.zCCCz......", ".........zCCCz.xooSSSSSoox.zCCCz......", ".........zCCCzxQRRRRRRRRRQxzCCCz......", "..........zzRRxQRRRRRRRRRQxRRzz.......", "...........xRRxQRRRRRRRRRQxRRx........", "...........xRRxQRRRTRTRRRQxRRx........", "...........oSSoQRRTTTTTRRQoSSo........", "...........oSSoQRRRTTTRRRQoSSo........", "...........oSSoQRRRRTRRRRQoSSo........", "...........oSSoQRRRRRRRRRQoSSo........", "...........oSSoQRRRRRRRRRQoSSo........", "...........oSSoQRRRRRRRRRQoSSo........", "...........oSSoRRRRRRRRRRRoSSo........", "...........oSSoRRRRRRRRRRRoSSo........", "...........oSSoRRRRRRRRRRRoSSo........", "...........oSSoRRRRRRRRRRRoSSo........", "............ooxRRRRRRRRRRRxoo.........", "..............xQRQRQRQRQRQx...........", "...............oSSSoxoSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "..............xBBBBx.xBBBBx...........", "..............xBBBBx.xBBBBx...........", "..............xBBBBx.xBBBBx...........", "...............xxxx...xxxx............"], "pal": {"C": "#d4741c", "T": "#ffffff", "o": "#8a3c0e", "B": "#8a4a1a", "x": "#7a6a70", "R": "#ffb6c4", "S": "#ffe6d0", "Z": "#b85c12", "Q": "#ef8aa0", "w": "#ffffff", "z": "#7a3208", "E": "#1a1418", "m": "#ff8f86", "k": "#ff9a92", "c": "#f09a32"}}, "boy": {"rows": ["......................................", ".................zzzzzzz..............", "...............zzCCCCCCCzz............", ".............zzCCCCCCCCCCCzz..........", "............zCCCCCCCCCCCCCCCz.........", "...........zCCCcccccccccccCCCz........", "..........zCCCcccccccccccccCCCz.......", "..........zCCccccCCCCCCCccccCCz.......", ".........zCCCccCCCCCCCCCCCccCCCz......", ".........zCCCCCCCCCCCCCCCCCCCCCz......", ".........zCCCCCzCCCzCCCzCCzCCCCz......", ".........zCCCCCzCCCzCCCzCCzCCCCz......", ".........zCZCZCzCZCzCZCzCZzZCZCz......", ".........zCCCCCzzCCzCzCzCzzCCCCz......", ".........zCCCzCzSzCzzSzCzSzzCCCz......", ".........zCCCSzESSzSSSSzSEESCCCz......", ".........zCCCSwESSSSSSSSSEwSCCCz......", ".........zCCCSEESSSSSSSSSEESCCCz......", "..........zzzkkkSSoooooSSkkkzzz.......", "............okkkSSommmoSSkkko.........", ".............oSSSSommmoSSSSo..........", "..............oSSSoooooSSSo...........", "...............oSSSSSSSSSo............", "...............xooSSSSSoox............", "............xxxtTTTTTTTTTtxxx.........", "...........xTTxtTTTTTTTTTtxTTx........", "...........xTTxtTTTTTTTTTtxTTx........", "...........xTTxtTTTJTJTTTtxTTx........", "...........oSSotTTJJJJJTTtoSSo........", "...........oSSotTTTJJJTTTtoSSo........", "...........oSSotTTTTJTTTTtoSSo........", "...........oSSotTTTTTTTTTtoSSo........", "...........oSSotTTTTTTTTTtoSSo........", "...........oSSotTTTTTTTTTtoSSo........", "...........oSSoJJJJJJJJJJJoSSo........", "...........oSSoJJJJJJJJJJJoSSo........", "...........oSSoJJJJJJJJJJJoSSo........", "...........oSSoJJJJJqJJJJJoSSo........", "............ooxJJJJJqJJJJJxoo.........", "..............xJJJJJqJJJJJx...........", "...............oSSSoxoSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "...............oSSSo.oSSSo............", "..............xBBBBx.xBBBBx...........", "..............xBBBBx.xBBBBx...........", "..............xBBBBx.xBBBBx...........", "...............xxxx...xxxx............"], "pal": {"C": "#d4741c", "T": "#ffffff", "o": "#8a3c0e", "B": "#8a4a1a", "x": "#7a6a70", "S": "#ffe6d0", "Z": "#b85c12", "w": "#ffffff", "t": "#dfe6ee", "q": "#5a90c8", "J": "#7ab8f0", "z": "#7a3208", "E": "#1a1418", "m": "#ff8f86", "k": "#ff9a92", "c": "#f09a32"}}};
const SPR = {
  bed: [
    "KKKKK...................","KnnnK...................","KnnnK...................","KnnnKKKKKKKKKKKKKKKKKKK.",
    "KnnKWWWWKPpPpPpPpPpPpPPK","KnnKWWWWKpPpPpPpPpPpPpPK","KnnKKKKKKPpPpPpPpPpPpPPK","KnnKPPPPPPPPPPPPPPPPPPPK",
    "KnnKKKKKKKKKKKKKKKKKKKKK","KnnnnnnnnnnnnnnnnnnnnnnK","KKKKKKKKKKKKKKKKKKKKKKKK","KnK..................KnK",
    "KKK..................KKK"],
  amp: [
    "KKKKKKKKKKKK","KDDDDDDDDDDK","KDOODDDDggDK","KKKKKKKKKKKK","KDGDGDGDGDGK","KGDGDGDGDGDK",
    "KDGDGDGDGDGK","KGDGDGDGDGDK","KDGDGDGDGDGK","KGDGDGDGDGDK","KDDDDDDDDDDK","KKKKKKKKKKKK"],
  guitar: [
    "...KKK...","...KDK...","...KKK...","....n....","....n....","....n....","....n....","....n....",
    "....n....","....n....","...KnK...","..KPPPK..",".KPPPPPK.",".KPPKPPK.","..KPPPK..",".KPPPPPK.",
    "KPPPPPPPK","KPPKKKPPK","KPPPPPPPK",".KPPPPPK.","..KKKKK..","..K...K..",".K.....K.","K.......K"],
  poster: [
    "KKKKKKKKKKKK","KDDDDDDDDDDK","KDDDDYYDDDDK","KDDDYYDDDDDK","KDDYYYYYDDDK","KDDDDYYDDDDK",
    "KDDDYYDDDDDK","KDDDYDDDDDDK","KDDDDDDDDDDK","KDPDPDPPDPDK","KDPPDDPDPPDK","KDDDDDDDDDDK","KKKKKKKKKKKK"],
  window: [
    "KKKKKKKKKKKKKKKK","KCCCCCCKCCCCCCCK","KCWWCCCKCCCCCCCK","KCCCCCCKCCCWWCCK","KCCCCCCKCCCCCCCK",
    "KKKKKKKKKKKKKKKK","KCCCCCCKCCCCCCCK","KCCCCCCKCCCCCCCK","KCCCCCCKCCCCCCCK","KKKKKKKKKKKKKKKK",
    "KggggggggggggggK","KKKKKKKKKKKKKKKK"],
  desk: [
    "....KKKKKKKKKK......","....KggggggggK......","....KgCCCCCCgK......","....KgCCCCCCgK......",
    "....KgCCCCCCgK......","....KggggggggK......","....KKKKKKKKKK......","......KggggK........",
    "KKKKKKKKKKKKKKKKKKKK","KnnnnnnnnnnnnnnnnnnK","KKKKKKKKKKKKKKKKKKKK","KnK..............KnK",
    "KnK..............KnK","KnK..............KnK","KnK..............KnK","KKK..............KKK"],
  jar: [
    ".RR.PP..",".RRKPP..","..K.K...","KKKKKKKK","KWRWPWRK","KWWWWWWK","KWPWRWPK","KWWWWWWK","KKKKKKKK"],
  rug: [
    "....PPPPPPPPPPPPPPPPPP....","..PPpPpPpPpPpPpPpPpPpPPP..","PPpPpPpPpPpPpPpPpPpPpPpPPP",
    "..PPpPpPpPpPpPpPpPpPpPPP..","....PPPPPPPPPPPPPPPPPP...."],
};
const spriteCache = {};
function sprite(name) {
  if (spriteCache[name]) return spriteCache[name];
  const rows = CHARS[name] ? CHARS[name].rows : SPR[name], pal = CHARS[name] ? CHARS[name].pal : PAL;
  const w = Math.max(...rows.map(r => r.length)), h = rows.length;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (pal[ch]) { x.fillStyle = pal[ch]; x.fillRect(i, j, 1, 1); } }));
  return spriteCache[name] = { url: c.toDataURL(), w, h };
}
function img(name, scale) {
  const s = sprite(name);
  return `<img src="${s.url}" width="${s.w * scale}" height="${s.h * scale}" alt="">`;
}
/* 방명록 손님용 미니미 8가지 */
const MM_PRESETS = (() => {
  const H = {
    brown: null,
    black: { C: '#3a3036', c: '#5a4c56', Z: '#241c22', o: '#18121a', z: '#100c10' },
    blond: { C: '#f0cc6a', c: '#ffeaa4', Z: '#c89c3c', o: '#8a6a20', z: '#6a5018' },
    pink:  { C: '#ff8fbf', c: '#ffc2dc', Z: '#e0609a', o: '#a03a6a', z: '#7a2a50' },
  };
  const ed = (rows, fn) => rows.map((r, y) => [...r].map((ch, x) => fn(ch, x, y) || ch).join(''));
  const body = y => y >= 24 && y <= 33, low = y => y >= 34 && y <= 39;
  const OUT = {
    dress: [r => r, {}],
    /* 세일러복 */
    sailor: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && (ch === 'R' || ch === 'T')) return y <= 26 ? 'n' : (y <= 29 && x >= 18 && x <= 22 ? 'r' : 'w');
      if (body(y) && ch === 'Q') return 'n';
      if (low(y) && /[RQT]/.test(ch)) return (x % 2 && y > 34) ? 'N' : 'n';
      if (y >= 42 && y <= 46 && ch === 'S') return 'w';
    }), { n: '#2c3c6c', N: '#1c2850', r: '#e04a4a' }],
    /* 줄무늬 티 + 청치마 */
    stripe: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && /[RQT]/.test(ch)) return y % 2 ? 'a' : 'w';
      if (body(y + 0) && false) return;
      if ((y === 25 || y === 26 || y === 27) && ch === 'R' && (x < 15 || x > 25)) return y % 2 ? 'a' : 'w';
      if (low(y) && /[RQT]/.test(ch)) return x === 20 ? 'D' : 'd';
    }), { a: '#5cc8a8', d: '#5a7ab8', D: '#3e5a94' }],
    /* 노란 티 + 멜빵 */
    overall: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && /[RQT]/.test(ch)) return (y >= 28 && x >= 16 && x <= 24) || ((x === 17 || x === 23) && y < 28) ? 'd' : 'y';
      if ((y >= 25 && y <= 27) && ch === 'R') return 'y';
      if (low(y) && /[RQT]/.test(ch)) return 'd';
      if (y === 29 && (x === 17 || x === 23)) return 'Y';
    }), { y: '#ffe27a', Y: '#fff6c8', d: '#4a6aa8' }],
    tee: [r => r, {}],
    /* 교복: 흰 셔츠 + 넥타이 + 남색 바지 */
    uniform: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && /[TJ]/.test(ch)) return x === 20 && y >= 24 && y <= 32 ? 'r' : ((x === 19 || x === 21) && y === 24 ? 'r' : 'w');
      if (body(y) && ch === 't') return 'g';
      if (low(y) && ch === 'J') return 'N';
      if (low(y) && ch === 'q') return 'n';
    }), { r: '#d03a4a', g: '#c8ccd4', N: '#2c3450', n: '#1c2238' }],
    /* 줄무늬 티 + 베이지 바지 */
    bstripe: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && /[TJ]/.test(ch)) return y % 2 ? 'a' : 'w';
      if ((y >= 25 && y <= 27) && ch === 'T') return y % 2 ? 'a' : 'w';
      if (low(y) && ch === 'J') return 'K';
      if (low(y) && ch === 'q') return 'L';
    }), { a: '#e85a5a', K: '#c8b088', L: '#9a845e' }],
    /* 후드티 (주머니 · 끈) + 검정 바지 */
    hoodie: [rows => ed(rows, (ch, x, y) => {
      if (body(y) && /[TJt]/.test(ch)) return (y >= 30 && y <= 32 && x >= 17 && x <= 23) ? 'H' : ((x === 18 || x === 22) && y >= 24 && y <= 27 ? 'w' : 'h');
      if ((y >= 25 && y <= 27) && ch === 'T') return 'h';
      if (low(y) && /[Jq]/.test(ch)) return 'b';
    }), { h: '#8ec4ec', H: '#6aa4d0', b: '#3a3a42' }],
  };
  return [['girl', 'brown', 'dress'], ['girl', 'black', 'sailor'], ['girl', 'blond', 'stripe'], ['girl', 'pink', 'overall'],
          ['boy', 'brown', 'tee'], ['boy', 'black', 'uniform'], ['boy', 'blond', 'bstripe'], ['boy', 'pink', 'hoodie']]
    .map(([base, h, o], i) => {
      const [fn, pal] = OUT[o];
      CHARS['mm' + i] = { rows: fn(CHARS[base].rows), pal: Object.assign({}, CHARS[base].pal, H[h] || {}, { w: '#ffffff' }, pal) };
      return 'mm' + i;
    })
    /* 8, 9번: 채미소 · 서미르 (있을 때만) */
    .concat(['miso', 'seomir'].filter(k => CHARS[k]));
})();
function mmCount() { return MM_PRESETS.length; }
function mmPreset(i) { const k = MM_PRESETS[i]; return k ? img(k, 1) : ''; }
function mmFor(name) {
  if (name === '서미르') return img('seomir', 1);
  const MM = { '박지훈': 'boy', '채사장': 'boy' };
  if (MM[name]) return img(MM[name], 1);
  let h = 0; for (const c of name) h += c.charCodeAt(0);
  return img(h % 2 ? 'girl' : 'boy', 1);
}

window.CYMM = { img: img, sprite: sprite, mmPreset: mmPreset, mmCount: mmCount, mmFor: mmFor };
})();
